import { describe, it, expect } from "vitest";
import { buildNetworkState } from "../src/unified.js";
import type { OtbrDiagnostic } from "../src/types.js";
import type { HaDeviceMap, HaDeviceInfo } from "../src/ha-client.js";

const makeDiag = (overrides: Partial<OtbrDiagnostic>): OtbrDiagnostic =>
  ({
    ExtAddress: "AABBCCDD11223344",
    Rloc16: 0x4400,  // Router ID = 17
    Mode: { RxOnWhenIdle: 1, DeviceType: 1, NetworkData: 1 },
    Connectivity: { ParentPriority: 0, LinkQuality3: 0, LinkQuality2: 0, LinkQuality1: 0, LeaderCost: 2, IdSequence: 0, ActiveRouters: 7, SedBufferSize: 0, SedDatagramCount: 0 },
    LeaderData: { PartitionId: 1, Weighting: 64, DataVersion: 1, StableDataVersion: 1, LeaderRouterId: 17 },
    IP6AddressList: ["fd00::1"],
    Route: { IdSequence: 0, RouteData: [] },
    MACCounters: {},
    ChildTable: [],
    ...overrides,
  }) as OtbrDiagnostic;

function makeHaMap(opts?: { byRloc16?: [number, HaDeviceInfo][]; byIp?: [string, HaDeviceInfo][] }): HaDeviceMap {
  return {
    byRloc16: new Map(opts?.byRloc16 ?? []),
    byIp: new Map(opts?.byIp ?? []),
  };
}

const baseOpts = {
  nodeState: "leader",
  networkName: "TestNet",
  routerCount: 2,
  leaderData: { PartitionId: 1, Weighting: 64, DataVersion: 1, StableDataVersion: 1, LeaderRouterId: 1 },
  activeDataset: { Channel: 15, PanId: 0x5507, NetworkName: "TestNet" },
  borderRouterRloc16: null as number | null,
};

const testDevInfo: HaDeviceInfo = {
  name: "Living Room Light",
  model: "LED Bulb",
  manufacturer: "Aqara",
  matchedBy: "rloc16",
};

function buildDevices(diagnostics: OtbrDiagnostic[], haMap: HaDeviceMap) {
  return buildNetworkState({ ...baseOpts, diagnostics, haMap }).devices;
}

describe("device matching", () => {
  it("matches device by RLOC16", () => {
    const result = buildDevices(
      [makeDiag({ Rloc16: 0x4400 })],
      makeHaMap({ byRloc16: [[0x4400, testDevInfo]] }),
    );
    expect(result).toHaveLength(1);
    expect(result[0].haName).toBe("Living Room Light");
  });

  it("matches device by IP address fallback", () => {
    const result = buildDevices(
      [makeDiag({ Rloc16: 0x4400, IP6AddressList: ["fd00::1", "fd00::2"] })],
      makeHaMap({ byIp: [["fd00::2", { ...testDevInfo, name: "Kitchen Sensor" }]] }),
    );
    expect(result[0].haName).toBe("Kitchen Sensor");
  });

  it("returns null haName when no match", () => {
    const result = buildDevices(
      [makeDiag({ Rloc16: 0x1000 })],
      makeHaMap({ byRloc16: [[0x2000, testDevInfo]] }),
    );
    expect(result[0].haName).toBeNull();
  });
});

describe("role detection", () => {
  it("identifies leader when LeaderRouterId matches derived router ID", () => {
    const result = buildDevices(
      [makeDiag({
        Rloc16: 0x4400,
        LeaderData: { PartitionId: 1, Weighting: 64, DataVersion: 1, StableDataVersion: 1, LeaderRouterId: 17 },
      })],
      makeHaMap(),
    );
    expect(result[0].role).toBe("leader");
  });

  it("identifies router when FTD with router-level RLOC16", () => {
    const result = buildDevices(
      [makeDiag({
        Rloc16: 0x3400,
        LeaderData: { PartitionId: 1, Weighting: 64, DataVersion: 1, StableDataVersion: 1, LeaderRouterId: 17 },
      })],
      makeHaMap(),
    );
    expect(result[0].role).toBe("router");
    expect(result[0].isFtd).toBe(true);
  });

  it("identifies child when MTD", () => {
    const result = buildDevices(
      [makeDiag({
        Rloc16: 0x3401,
        Mode: { RxOnWhenIdle: 1, DeviceType: 0, NetworkData: 0 },
        LeaderData: { PartitionId: 1, Weighting: 64, DataVersion: 1, StableDataVersion: 1, LeaderRouterId: 17 },
      })],
      makeHaMap(),
    );
    expect(result[0].role).toBe("child");
    expect(result[0].isFtd).toBe(false);
  });
});

describe("diagnostic data", () => {
  it("includes route and MAC counter data", () => {
    const result = buildDevices(
      [makeDiag({
        Route: { IdSequence: 1, RouteData: [{ RouteId: 13, LinkQualityOut: 2, LinkQualityIn: 3, RouteCost: 1 }] },
        MACCounters: { IfInErrors: 5, IfOutErrors: 3 },
      })],
      makeHaMap(),
    );
    expect(result[0].route).toHaveLength(1);
    expect(result[0].route[0].RouteId).toBe(13);
    expect(result[0].macCounters.IfInErrors).toBe(5);
  });
});

describe("buildNetworkState", () => {
  it("assembles full network state", () => {
    const result = buildNetworkState({
      ...baseOpts,
      diagnostics: [makeDiag({ Rloc16: 0x4400, IP6AddressList: ["fd00::1"] })],
      haMap: makeHaMap(),
    });

    expect(result.networkName).toBe("TestNet");
    expect(result.channel).toBe(15);
    expect(result.panId).toBe("0x5507");
    expect(result.borderRouterState).toBe("leader");
    expect(result.routerCount).toBe(2);
    expect(result.devices).toHaveLength(1);
    expect(result.fetchedAt).toBeTruthy();
  });
});
