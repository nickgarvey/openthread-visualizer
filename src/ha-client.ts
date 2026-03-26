import WebSocket from "ws";
import type { HaState } from "./types.js";

type FetchFn = typeof globalThis.fetch;

export interface HaDeviceInfo {
  /** HA-assigned name (name_by_user or default name) */
  name: string;
  /** Device model */
  model: string | null;
  /** Device manufacturer */
  manufacturer: string | null;
  /** How we matched this device */
  matchedBy: "rloc16" | "ip" | null;
}

/**
 * Map from OTBR device key (RLOC16 or IP) to HA device info.
 */
export interface HaDeviceMap {
  byRloc16: Map<number, HaDeviceInfo>;
  byIp: Map<string, HaDeviceInfo>;
}

export class HaClient {
  constructor(
    private baseUrl: string,
    private token: string,
    private fetchFn: FetchFn = globalThis.fetch,
  ) {}

  private get wsUrl(): string {
    return this.baseUrl.replace(/^http/, "ws") + "/api/websocket";
  }

  private async get<T>(path: string): Promise<T> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
    });
    if (!res.ok) {
      throw new Error(
        `HA ${path} returned ${res.status}: ${await res.text()}`,
      );
    }
    return res.json() as Promise<T>;
  }

  private async getStates(): Promise<HaState[]> {
    return this.get<HaState[]>("/api/states");
  }

  /**
   * Use HA WebSocket API to send a command and get the result.
   */
  private wsCommand<T>(type: string, params: Record<string, unknown> = {}): Promise<T> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl, { rejectUnauthorized: false });
      const timeout = setTimeout(() => {
        ws.close();
        reject(new Error(`WS command ${type} timed out`));
      }, 15000);

      ws.on("message", (data: Buffer) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === "auth_required") {
          ws.send(JSON.stringify({ type: "auth", access_token: this.token }));
        } else if (msg.type === "auth_ok") {
          ws.send(JSON.stringify({ id: 1, type, ...params }));
        } else if (msg.type === "result") {
          clearTimeout(timeout);
          ws.close();
          if (msg.success) {
            resolve(msg.result as T);
          } else {
            reject(new Error(`WS ${type}: ${msg.error?.message || "unknown error"}`));
          }
        }
      });

      ws.on("error", (err: Error) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
  }

  /**
   * Build a device map by:
   * 1. Getting device registry (names) via WS
   * 2. Getting states (Thread sensor IPs/RLOC16) via REST
   * 3. Pinging Matter devices for their IPs via WS
   */
  async buildDeviceMap(): Promise<HaDeviceMap> {
    const map: HaDeviceMap = {
      byRloc16: new Map(),
      byIp: new Map(),
    };

    // Step 1: Get device registry
    interface DeviceEntry {
      id: string;
      name: string;
      name_by_user: string | null;
      identifiers: [string, string][];
      connections: [string, string][];
      model: string | null;
      manufacturer: string | null;
    }
    const devices = await this.wsCommand<DeviceEntry[]>("config/device_registry/list");

    // Index devices by id
    const deviceById = new Map<string, DeviceEntry>();
    for (const d of devices) deviceById.set(d.id, d);

    // Step 2: Get entity registry to map entities to devices
    interface EntityEntry {
      entity_id: string;
      device_id: string | null;
      platform: string;
      unique_id: string;
    }
    const entities = await this.wsCommand<EntityEntry[]>("config/entity_registry/list");

    // Step 3: Get states for Thread sensor matching
    const states = await this.getStates();
    const stateMap = new Map<string, HaState>();
    for (const s of states) stateMap.set(s.entity_id, s);

    // Match Thread sensor devices by RLOC16 and IP
    const threadSuffixes = ["_thread_rloc16", "_thread_role", "_thread_ip_address", "_thread_channel"];
    const deviceThreadInfo = new Map<string, { rloc16: number | null; ip: string | null }>();

    for (const s of states) {
      const entityName = s.entity_id.replace(/^sensor\./, "");
      for (const suffix of threadSuffixes) {
        // Check direct suffix or numbered suffix (e.g. _thread_rloc16_2)
        const directMatch = entityName.endsWith(suffix);
        const numberedMatch = entityName.match(new RegExp(`${suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_(\\d+)$`));
        if (!directMatch && !numberedMatch) continue;

        // Find the device_id for this entity
        const entityEntry = entities.find(e => e.entity_id === s.entity_id);
        if (!entityEntry?.device_id) continue;

        if (!deviceThreadInfo.has(entityEntry.device_id)) {
          deviceThreadInfo.set(entityEntry.device_id, { rloc16: null, ip: null });
        }
        const info = deviceThreadInfo.get(entityEntry.device_id)!;

        if (suffix === "_thread_rloc16") {
          info.rloc16 = parseInt(s.state, 16);
        } else if (suffix === "_thread_ip_address") {
          info.ip = s.state;
        }
        break;
      }
    }

    // Register Thread sensor devices
    for (const [deviceId, threadInfo] of deviceThreadInfo) {
      const device = deviceById.get(deviceId);
      if (!device) continue;

      const devInfo: HaDeviceInfo = {
        name: device.name_by_user || device.name,
        model: device.model,
        manufacturer: device.manufacturer,
        matchedBy: null,
      };

      if (threadInfo.rloc16 !== null) {
        map.byRloc16.set(threadInfo.rloc16, { ...devInfo, matchedBy: "rloc16" });
      }
      if (threadInfo.ip) {
        map.byIp.set(threadInfo.ip, { ...devInfo, matchedBy: "ip" });
      }
    }

    // Step 4: Find Matter devices and ping them for IPs
    const matterDevices = devices.filter(d =>
      d.identifiers.some(([domain]) => domain === "matter") &&
      !d.identifiers.some(([domain]) => domain === "hassio") // exclude Matter Server addon
    );

    // Ping matter devices in parallel via individual WS connections
    const pingPromises = matterDevices.map(async (device) => {
      try {
        const result = await this.wsCommand<Record<string, boolean>>(
          "matter/ping_node",
          { device_id: device.id },
        );
        const ips = Object.keys(result).filter(ip => result[ip]);
        return { device, ips };
      } catch {
        return { device, ips: [] };
      }
    });

    const pingResults = await Promise.all(pingPromises);

    for (const { device, ips } of pingResults) {
      const devInfo: HaDeviceInfo = {
        name: device.name_by_user || device.name,
        model: device.model,
        manufacturer: device.manufacturer,
        matchedBy: "ip",
      };
      for (const ip of ips) {
        map.byIp.set(ip, devInfo);
      }
    }

    return map;
  }
}
