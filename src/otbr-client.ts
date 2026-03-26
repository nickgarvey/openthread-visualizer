import type {
  OtbrDiagnostic,
  OtbrDiagnosticBeta,
  OtbrLeaderData,
  OtbrActiveDataset,
} from "./types.js";

type FetchFn = typeof globalThis.fetch;

const DIAG_TYPES = [
  "extAddress", "rloc16", "mode", "connectivity", "route", "leaderData",
  "ipv6Addresses", "macCounters", "childTable",
];

/**
 * Normalize a beta camelCase diagnostic into our PascalCase OtbrDiagnostic.
 */
function normalizeBetaDiag(b: OtbrDiagnosticBeta): OtbrDiagnostic {
  return {
    ExtAddress: b.extAddress ?? "",
    Rloc16: typeof b.rloc16 === "string" ? parseInt(b.rloc16, 16) : (b.rloc16 ?? 0),
    Mode: {
      RxOnWhenIdle: b.mode?.rxOnWhenIdle ? 1 : 0,
      DeviceType: b.mode?.deviceTypeFTD ? 1 : 0,
      NetworkData: b.mode?.fullNetworkData ? 1 : 0,
    },
    Connectivity: {
      ParentPriority: b.connectivity?.parentPriority ?? 0,
      LinkQuality3: b.connectivity?.linkQuality3 ?? 0,
      LinkQuality2: b.connectivity?.linkQuality2 ?? 0,
      LinkQuality1: b.connectivity?.linkQuality1 ?? 0,
      LeaderCost: b.connectivity?.leaderCost ?? -1,
      IdSequence: b.connectivity?.idSequence ?? 0,
      ActiveRouters: b.connectivity?.activeRouters ?? 0,
      SedBufferSize: b.connectivity?.sedBufferSize ?? 0,
      SedDatagramCount: b.connectivity?.sedDatagramCount ?? 0,
    },
    Route: {
      IdSequence: b.route?.idSequence ?? 0,
      RouteData: (b.route?.routeData ?? []).map(r => ({
        RouteId: r.routeId,
        LinkQualityOut: r.linkQualityOut,
        LinkQualityIn: r.linkQualityIn,
        RouteCost: r.routeCost,
      })),
    },
    LeaderData: b.leaderData ? {
      PartitionId: b.leaderData.partitionId,
      Weighting: b.leaderData.weighting,
      DataVersion: b.leaderData.dataVersion,
      StableDataVersion: b.leaderData.stableDataVersion,
      LeaderRouterId: b.leaderData.leaderRouterId,
    } : { PartitionId: 0, Weighting: 0, DataVersion: 0, StableDataVersion: 0, LeaderRouterId: 0 },
    IP6AddressList: b.ipv6Addresses ?? [],
    MACCounters: b.macCounters ?? {},
    ChildTable: (b.childTable ?? []).map(c => ({
      ChildId: c.childId ?? 0,
      Rloc16: typeof c.rloc16 === "string" ? parseInt(c.rloc16, 16) : (c.rloc16 ?? 0),
    })),
  };
}

/** Normalize leader data from either PascalCase or camelCase. */
function normalizeLeaderData(raw: Record<string, unknown>): OtbrLeaderData {
  return {
    PartitionId: (raw.PartitionId ?? raw.partitionId ?? 0) as number,
    Weighting: (raw.Weighting ?? raw.weighting ?? 0) as number,
    DataVersion: (raw.DataVersion ?? raw.dataVersion ?? 0) as number,
    StableDataVersion: (raw.StableDataVersion ?? raw.stableDataVersion ?? 0) as number,
    LeaderRouterId: (raw.LeaderRouterId ?? raw.leaderRouterId ?? 0) as number,
  };
}

/** Normalize active dataset from either PascalCase or camelCase. */
function normalizeDataset(raw: Record<string, unknown>): OtbrActiveDataset {
  return {
    NetworkName: (raw.NetworkName ?? raw.networkName) as string | undefined,
    Channel: (raw.Channel ?? raw.channel) as number | undefined,
    PanId: (raw.PanId ?? raw.panId) as number | undefined,
    ExtPanId: (raw.ExtPanId ?? raw.extPanId) as string | undefined,
    NetworkKey: (raw.NetworkKey ?? raw.networkKey) as string | undefined,
    MeshLocalPrefix: (raw.MeshLocalPrefix ?? raw.meshLocalPrefix) as string | undefined,
  };
}

interface JsonApiEnvelope<T> {
  data: T;
  meta?: { collection?: { total: number } };
}

interface JsonApiDevice {
  id: string;
  type: string;
  attributes: Record<string, unknown>;
}

interface JsonApiDiagnostic {
  id: string;
  type: string;
  attributes: OtbrDiagnosticBeta;
}

export class OtbrClient {
  constructor(
    private baseUrl: string,
    private fetchFn: FetchFn = globalThis.fetch,
  ) {}

  private async get<T>(path: string): Promise<T> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      throw new Error(
        `OTBR ${path} returned ${res.status}: ${await res.text()}`,
      );
    }
    return res.json() as Promise<T>;
  }

  private async tryGet<T>(path: string): Promise<T | null> {
    try {
      const res = await this.fetchFn(`${this.baseUrl}${path}`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return null;
      return res.json() as Promise<T>;
    } catch {
      return null;
    }
  }

  private async jsonApi<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Accept: "application/vnd.api+json",
        ...(body ? { "Content-Type": "application/vnd.api+json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) {
      throw new Error(`OTBR ${path} returned ${res.status}`);
    }
    return res.json() as Promise<T>;
  }

  private async getText(path: string): Promise<string> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      headers: { Accept: "text/plain" },
    });
    if (!res.ok) {
      throw new Error(
        `OTBR ${path} returned ${res.status}: ${await res.text()}`,
      );
    }
    const text = await res.text();
    return text.replace(/^"|"$/g, "");
  }

  /**
   * Get diagnostics via the OTBR beta API flow:
   * 1. POST updateDeviceCollectionTask → multicast discovery → populates /api/devices
   * 2. Read /api/devices to get extended addresses
   * 3. POST getNetworkDiagnosticTask for each device (unicast) → results in /api/diagnostics
   * 4. Read /api/diagnostics
   */
  async getDiagnostics(): Promise<OtbrDiagnostic[]> {
    // Step 1: Discover devices via multicast
    const extAddresses = await this.discoverDevices();
    if (extAddresses.length === 0) return [];

    // Step 2: Query each device for diagnostics (unicast)
    const actionIds = await Promise.all(
      extAddresses.map(addr => this.createDiagnosticAction(addr)),
    );
    const validIds = actionIds.filter((id): id is string => id !== null);
    if (validIds.length === 0) return [];

    // Step 3: Poll until all complete (max 20s)
    await this.waitForActions(validIds, 20_000);

    // Step 4: Read diagnostic results
    const results = await this.tryGet<OtbrDiagnosticBeta[]>("/api/diagnostics");
    if (results && Array.isArray(results) && results.length > 0) {
      return this.deduplicateDiags(results.map(normalizeBetaDiag));
    }

    // Try JSON:API envelope
    try {
      const envelope = await this.jsonApi<JsonApiEnvelope<JsonApiDiagnostic[]>>(
        "GET", "/api/diagnostics",
      );
      if (envelope.data?.length > 0) {
        return this.deduplicateDiags(envelope.data.map(d => normalizeBetaDiag(d.attributes)));
      }
    } catch { /* ignore */ }

    return [];
  }

  /** Remove duplicate diagnostics (same ExtAddress), preferring entries with richer data. */
  private deduplicateDiags(diags: OtbrDiagnostic[]): OtbrDiagnostic[] {
    const byAddr = new Map<string, OtbrDiagnostic>();
    for (const d of diags) {
      const existing = byAddr.get(d.ExtAddress);
      if (!existing || this.diagScore(d) >= this.diagScore(existing)) {
        byAddr.set(d.ExtAddress, d);
      }
    }
    return Array.from(byAddr.values());
  }

  /** Score a diagnostic by how much useful data it contains. */
  private diagScore(d: OtbrDiagnostic): number {
    let score = 0;
    const c = d.Connectivity;
    if (c && (c.LinkQuality1 + c.LinkQuality2 + c.LinkQuality3) > 0) score += 10;
    if (c && c.ActiveRouters > 0) score += 5;
    if (d.Route?.RouteData?.length > 0) score += 3;
    if (d.ChildTable?.length > 0) score += 2;
    if (d.IP6AddressList?.length > 0) score += 1;
    return score;
  }

  /**
   * Trigger multicast device discovery and return discovered extended addresses.
   */
  private async discoverDevices(): Promise<string[]> {
    try {
      const result = await this.jsonApi<JsonApiEnvelope<Array<{ id: string }>>>(
        "POST", "/api/actions",
        {
          data: [{
            type: "updateDeviceCollectionTask",
            attributes: {
              maxAge: 60,
              maxRetries: 2,
              deviceCount: 20,
              timeout: 15,
            },
          }],
        },
      );

      const actionId = result.data?.[0]?.id;
      if (!actionId) return [];

      await this.waitForActions([actionId], 20_000);

      // Read discovered devices
      const devices = await this.jsonApi<JsonApiEnvelope<JsonApiDevice[]>>(
        "GET", "/api/devices",
      );
      return devices.data?.map(d => d.id) ?? [];
    } catch (err) {
      console.error("Device discovery failed:", err instanceof Error ? err.message : err);
      return [];
    }
  }

  private async createDiagnosticAction(extAddress: string): Promise<string | null> {
    try {
      const result = await this.jsonApi<JsonApiEnvelope<Array<{ id: string }>>>(
        "POST", "/api/actions",
        {
          data: [{
            type: "getNetworkDiagnosticTask",
            attributes: {
              destination: extAddress,
              destinationType: "extended",
              types: DIAG_TYPES,
              timeout: 15,
            },
          }],
        },
      );
      return result.data?.[0]?.id ?? null;
    } catch {
      return null;
    }
  }

  private async waitForActions(actionIds: string[], timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    const completed = new Set<string>();

    while (completed.size < actionIds.length && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 1500));
      for (const id of actionIds) {
        if (completed.has(id)) continue;
        try {
          const a = await this.jsonApi<{ data: { attributes: { status: string } } }>(
            "GET", `/api/actions/${id}`,
          );
          const status = a.data.attributes.status;
          if (status !== "pending" && status !== "active") {
            completed.add(id);
          }
        } catch {
          completed.add(id); // treat errors as done
        }
      }
    }
  }

  async getNodeState(): Promise<string> {
    return this.getText("/node/state");
  }

  async getNetworkName(): Promise<string> {
    return this.getText("/node/network-name");
  }

  async getRouterCount(): Promise<number> {
    const text = await this.getText("/node/num-of-router");
    return parseInt(text, 10);
  }

  async getActiveDataset(): Promise<OtbrActiveDataset> {
    const raw = await this.get<Record<string, unknown>>("/node/dataset/active");
    return normalizeDataset(raw);
  }

  async getLeaderData(): Promise<OtbrLeaderData> {
    const raw = await this.get<Record<string, unknown>>("/node/leader-data");
    return normalizeLeaderData(raw);
  }

  async getRloc16(): Promise<number> {
    const text = await this.getText("/node/rloc16");
    return parseInt(text, 10);
  }
}
