import { loadConfig } from "./config.js";
import { OtbrClient } from "./otbr-client.js";
import { HaClient } from "./ha-client.js";
import { buildNetworkState } from "./unified.js";

const config = loadConfig();
const otbr = new OtbrClient(config.otbrUrl);
const ha = config.haToken ? new HaClient(config.haUrl, config.haToken) : null;

const command = process.argv[2];

async function main() {
  switch (command) {
    case "diagnostics": {
      console.log("--- OTBR Diagnostics ---");
      const diag = await otbr.getDiagnostics();
      console.log(JSON.stringify(diag, null, 2));
      break;
    }

    case "node-state": {
      console.log("--- Node State ---");
      const state = await otbr.getNodeState();
      console.log(state);
      break;
    }

    case "network-info": {
      console.log("--- Network Info ---");
      const [name, routerCount, dataset, leader] = await Promise.all([
        otbr.getNetworkName(),
        otbr.getRouterCount(),
        otbr.getActiveDataset(),
        otbr.getLeaderData(),
      ]);
      console.log("Network Name:", name);
      console.log("Router Count:", routerCount);
      console.log("Active Dataset:", JSON.stringify(dataset, null, 2));
      console.log("Leader Data:", JSON.stringify(leader, null, 2));
      break;
    }

    case "ha-map": {
      if (!ha) { console.error("HA_TOKEN not set"); process.exit(1); }
      console.log("--- HA Device Map ---");
      const haMap = await ha.buildDeviceMap();
      console.log("By RLOC16:");
      for (const [rloc, info] of haMap.byRloc16) {
        console.log(`  0x${rloc.toString(16)}: ${info.name} (${info.manufacturer} ${info.model})`);
      }
      console.log("By IP:");
      for (const [ip, info] of haMap.byIp) {
        console.log(`  ${ip}: ${info.name} (${info.manufacturer} ${info.model})`);
      }
      break;
    }

    case "unified": {
      if (!ha) { console.error("HA_TOKEN not set"); process.exit(1); }
      console.log("--- Unified Network State ---");
      const [diagnostics, haMap, nodeState, networkName, routerCount2, leaderData2, activeDataset2, brRloc16] =
        await Promise.all([
          otbr.getDiagnostics(),
          ha.buildDeviceMap(),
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
        routerCount: routerCount2,
        leaderData: leaderData2,
        activeDataset: activeDataset2,
        borderRouterRloc16: brRloc16,
      });

      console.log(JSON.stringify(networkState, null, 2));
      break;
    }

    default:
      console.log("Usage: cli.ts <command>");
      console.log("Commands: diagnostics, node-state, network-info, ha-map, unified");
      break;
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
