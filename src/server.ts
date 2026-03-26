import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { loadConfig } from "./config.js";
import { OtbrClient } from "./otbr-client.js";
import { HaClient, type HaDeviceMap } from "./ha-client.js";
import { buildNetworkState } from "./unified.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const config = loadConfig();
const otbr = new OtbrClient(config.otbrUrl);
const ha = config.haToken ? new HaClient(config.haUrl, config.haToken) : null;

const app = express();

// Cache the HA device map (refreshed every 60s since matter pings are slow)
let cachedHaMap: HaDeviceMap | null = null;
let haMapLastFetch = 0;
const HA_MAP_TTL = 60_000;

async function getHaMap(): Promise<HaDeviceMap> {
  const now = Date.now();
  if (cachedHaMap && now - haMapLastFetch < HA_MAP_TTL) {
    return cachedHaMap;
  }
  if (!ha) {
    return { byRloc16: new Map(), byIp: new Map() };
  }
  try {
    cachedHaMap = await ha.buildDeviceMap();
    haMapLastFetch = now;
    console.log(
      `HA device map refreshed: ${cachedHaMap.byRloc16.size} by RLOC16, ${cachedHaMap.byIp.size} by IP`,
    );
    return cachedHaMap;
  } catch (err: unknown) {
    console.error("Error building HA device map:", err instanceof Error ? err.message : err);
    return cachedHaMap ?? { byRloc16: new Map(), byIp: new Map() };
  }
}

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/network", async (_req, res) => {
  try {
    const [diagnostics, haMap, nodeState, networkName, routerCount, leaderData, activeDataset, brRloc16] =
      await Promise.all([
        otbr.getDiagnostics(),
        getHaMap(),
        otbr.getNodeState(),
        otbr.getNetworkName(),
        otbr.getRouterCount(),
        otbr.getLeaderData(),
        otbr.getActiveDataset(),
        otbr.getRloc16(),
      ]);

    const networkState = buildNetworkState({
      diagnostics,
      haMap,
      nodeState,
      networkName,
      routerCount,
      leaderData,
      activeDataset,
      borderRouterRloc16: brRloc16,
    });

    res.json(networkState);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Error fetching network state:", message);
    res.status(500).json({ error: message });
  }
});

app.listen(config.port, () => {
  console.log(`OpenThread Visualizer running on http://localhost:${config.port}`);
});
