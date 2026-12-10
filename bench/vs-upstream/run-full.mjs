import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
const here = path.dirname(fileURLToPath(import.meta.url));
const WL = path.join(here, "full-workload.mjs");
const FORK = path.resolve(here, "../../packages/realm/dist/platform/node/index.js");
const VANILLA = path.join(here, "node_modules/realm/dist/platform/node/index.js");
const configs = [
  { label: "vanilla", mod: VANILLA, env: {} },
  { label: "fork-legacy", mod: FORK, env: {} },
  { label: "fork-min2", mod: FORK, env: { REALM_SYNC_PROTOCOL: "minimal2" } },
];
const results = {};
for (const c of configs) results[c.label] = [];
for (let t = 0; t < 3; t++) {
  for (const c of configs) {
    const r = spawnSync("node", [WL, c.mod, c.label], { env: { ...process.env, ...c.env }, encoding: "utf8", timeout: 300000 });
    const line = (r.stdout || "").split("\n").find((l) => l.startsWith("FULLJSON|"));
    if (!line) { console.error(`${c.label} t${t} FAIL: ${(r.stderr || "").slice(0, 150)}`); continue; }
    results[c.label].push(JSON.parse(line.slice(9)));
  }
}
const dims = [
  ["idxQueryMs", "indexed query (ms/query)"],
  ["strQueryMs", "unindexed string query (ms)"],
  ["sortedIterMs", "sorted iteration 100 (ms)"],
  ["aggregateMs", "aggregation sum+avg (ms)"],
  ["linkTraversalMs", "link traversal 500 owners (ms)"],
  ["notifyLatencyMs", "notification latency (ms)"],
  ["largeTxnMs", "large txn 5k objects (ms)"],
  ["deletePerSec", "delete throughput (/s)"],
  ["largePayloadMs", "20KB payload write (ms)"],
  ["mixedMs", "mixed 80/20 (ms/cycle)"],
  ["reopenMs", "reopen time (ms)"],
  ["compactMs", "compaction (ms)"],
  ["encOpenMs", "encrypted open (ms)"],
  ["rssMB", "RSS after load (MB)"],
  ["fileSizeMB", "file size (MB)"],
];
const med = (arr) => arr.sort((a, b) => a - b)[Math.floor(arr.length / 2)];
console.log("\nDIM|dimension|vanilla|fork-legacy|fork-min2");
for (const [key, name] of dims) {
  const vals = {};
  for (const c of configs) {
    const arr = results[c.label].map((r) => r[key]).filter((x) => x != null);
    vals[c.label] = arr.length ? med(arr) : null;
  }
  if (vals.vanilla != null) console.log(`DIM|${name}|${vals.vanilla}|${vals["fork-legacy"]}|${vals["fork-min2"]}`);
}
console.log("ENDFULL");
