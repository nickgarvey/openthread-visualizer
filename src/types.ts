// OTBR API response types (PascalCase as returned by API)

export interface OtbrDiagnostic {
  ExtAddress: string;
  Rloc16: number;
  Mode: {
    RxOnWhenIdle: number;
    DeviceType: number;  // 1 = FTD, 0 = MTD
    NetworkData: number;
  };
  Connectivity: {
    ParentPriority: number;
    LinkQuality3: number;
    LinkQuality2: number;
    LinkQuality1: number;
    LeaderCost: number;
    IdSequence: number;
    ActiveRouters: number;
    SedBufferSize: number;
    SedDatagramCount: number;
  };
  Route: {
    IdSequence: number;
    RouteData: Array<{
      RouteId: number;
      LinkQualityOut: number;
      LinkQualityIn: number;
      RouteCost: number;
    }>;
  };
  LeaderData: {
    PartitionId: number;
    Weighting: number;
    DataVersion: number;
    StableDataVersion: number;
    LeaderRouterId: number;
  };
  IP6AddressList: string[];
  MACCounters: Record<string, number>;
  ChildTable: Array<{ ChildId: number; Rloc16: number }>;
  NetworkData?: string;
  ChannelPages?: string;
}

export interface OtbrLeaderData {
  PartitionId: number;
  Weighting: number;
  DataVersion: number;
  StableDataVersion: number;
  LeaderRouterId: number;
}

export interface OtbrActiveDataset {
  NetworkName?: string;
  Channel?: number;
  PanId?: number;
  ExtPanId?: string;
  NetworkKey?: string;
  MeshLocalPrefix?: string;
}

// Beta API diagnostic result (camelCase, from /api/diagnostics)
export interface OtbrDiagnosticBeta {
  extAddress?: string;
  rloc16?: number;
  mode?: {
    rxOnWhenIdle?: boolean;
    deviceTypeFTD?: boolean;
    fullNetworkData?: boolean;
  };
  connectivity?: {
    parentPriority?: number;
    linkQuality3?: number;
    linkQuality2?: number;
    linkQuality1?: number;
    leaderCost?: number;
    idSequence?: number;
    activeRouters?: number;
    sedBufferSize?: number;
    sedDatagramCount?: number;
  };
  route?: {
    idSequence?: number;
    routeData?: Array<{
      routeId: number;
      linkQualityOut: number;
      linkQualityIn: number;
      routeCost: number;
    }>;
  };
  leaderData?: {
    partitionId: number;
    weighting: number;
    dataVersion: number;
    stableDataVersion: number;
    leaderRouterId: number;
  };
  ipv6Addresses?: string[];
  macCounters?: Record<string, number>;
  childTable?: Array<{ childId: number; rloc16: number }>;
}

// Home Assistant types

export interface HaState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed: string;
  last_updated: string;
}

// Unified types

export interface RouteData {
  RouteId: number;
  LinkQualityOut: number;
  LinkQualityIn: number;
  RouteCost: number;
}

export interface UnifiedDevice {
  extAddress: string;
  rloc16: number;
  role: string;
  isFtd: boolean;
  ipAddresses: string[];
  haName: string | null;
  haModel: string | null;
  haManufacturer: string | null;
  leaderCost: number;
  activeRouters: number;
  linkQuality3: number;
  linkQuality2: number;
  linkQuality1: number;
  route: RouteData[];
  macCounters: Record<string, number>;
  childTable: Array<{ ChildId: number; Rloc16: number }>;
  isBorderRouter?: boolean;
}

export interface NetworkState {
  networkName: string;
  channel: number | null;
  panId: string | null;
  extPanId: string | null;
  borderRouterState: string;
  routerCount: number | null;
  leaderData: OtbrLeaderData | null;
  devices: UnifiedDevice[];
  fetchedAt: string;
}
