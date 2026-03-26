import type {
  OtbrDiagnostic,
  UnifiedDevice,
  NetworkState,
  OtbrLeaderData,
  OtbrActiveDataset,
} from "./types.js";
import type { HaDeviceInfo, HaDeviceMap } from "./ha-client.js";

/**
 * Derive router ID from RLOC16 (upper 6 bits of the 16-bit address).
 */
function routerIdFromRloc16(rloc16: number): number {
  return rloc16 >> 10;
}

/**
 * Match an OTBR device to an HA device by RLOC16, then by IP address.
 */
function findHaMatch(
  diag: OtbrDiagnostic,
  haMap: HaDeviceMap,
): HaDeviceInfo | null {
  // Primary: match by RLOC16
  const byRloc = haMap.byRloc16.get(diag.Rloc16);
  if (byRloc) return byRloc;

  // Fallback: match by any IP address
  for (const ip of diag.IP6AddressList ?? []) {
    const byIp = haMap.byIp.get(ip);
    if (byIp) return byIp;
  }

  return null;
}

function buildDeviceList(
  diagnostics: OtbrDiagnostic[],
  haMap: HaDeviceMap,
): UnifiedDevice[] {
  return diagnostics.map((diag) => {
    const match = findHaMatch(diag, haMap);
    const routerId = routerIdFromRloc16(diag.Rloc16);

    // Determine role
    let role: string;
    if (diag.LeaderData && diag.LeaderData.LeaderRouterId === routerId) {
      role = "leader";
    } else if (diag.Mode?.DeviceType === 1) {
      // FTD with a router-level RLOC16 (child ID portion is 0)
      role = (diag.Rloc16 & 0x01ff) === 0 ? "router" : "child";
    } else {
      role = "child";
    }

    return {
      extAddress: diag.ExtAddress,
      rloc16: diag.Rloc16,
      role,
      isFtd: diag.Mode?.DeviceType === 1,
      ipAddresses: diag.IP6AddressList ?? [],
      haName: match?.name ?? null,
      haModel: match?.model ?? null,
      haManufacturer: match?.manufacturer ?? null,
      leaderCost: diag.Connectivity?.LeaderCost ?? -1,
      activeRouters: diag.Connectivity?.ActiveRouters ?? 0,
      linkQuality3: diag.Connectivity?.LinkQuality3 ?? 0,
      linkQuality2: diag.Connectivity?.LinkQuality2 ?? 0,
      linkQuality1: diag.Connectivity?.LinkQuality1 ?? 0,
      route: diag.Route?.RouteData ?? [],
      macCounters: diag.MACCounters ?? {},
      childTable: diag.ChildTable ?? [],
    };
  });
}

export function buildNetworkState(opts: {
  diagnostics: OtbrDiagnostic[];
  haMap: HaDeviceMap;
  nodeState: string;
  networkName: string;
  routerCount: number | null;
  leaderData: OtbrLeaderData | null;
  activeDataset: OtbrActiveDataset | null;
  borderRouterRloc16: number | null;
}): NetworkState {
  const devices = buildDeviceList(opts.diagnostics, opts.haMap);

  // Label the border router device if it has no HA name
  if (opts.borderRouterRloc16 !== null) {
    const br = devices.find(d => d.rloc16 === opts.borderRouterRloc16);
    if (br && !br.haName) {
      br.haName = "Border Router";
      br.isBorderRouter = true;
    }
  }

  return {
    networkName: opts.networkName,
    channel: opts.activeDataset?.Channel ?? null,
    panId: opts.activeDataset?.PanId
      ? `0x${opts.activeDataset.PanId.toString(16).toUpperCase()}`
      : null,
    extPanId: opts.activeDataset?.ExtPanId ?? null,
    borderRouterState: opts.nodeState,
    routerCount: opts.routerCount,
    leaderData: opts.leaderData,
    devices,
    fetchedAt: new Date().toISOString(),
  };
}
