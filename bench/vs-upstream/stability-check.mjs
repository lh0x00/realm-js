// Focused stability check: read throughput + legacy tiny-commit, 6 interleaved trials each side
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
const here = path.dirname(fileURLToPath(import.meta.url));
const WL = path.join(here, "workload.mjs");
const FORK = path.resolve(here, "../../packages/realm/dist/platform/node/index.js");
const VANILLA = path.join(here, "node_modules/realm/dist/platform/node/index.js");
const reads = { vanilla: [], fork: [] };
const tinys = { vanilla: [], fork: [] };
for (let t = 0; t < 6; t++) {
  for (const [label, mod] of [["vanilla", VANILLA], ["fork", FORK]]) {
    const r = spawnSync("node", [WL, mod, label], { encoding: "utf8", timeout: 180000 });
    const line = (r.stdout || "").split("\n").find((l) => l.startsWith("CMPJSON|"));
    if (!line) continue;
    const d = JSON.parse(line.slice(8));
    reads[label].push(d.readPerSec);
    tinys[label].push(d.tinyCommitMs.med);
  }
}
const stats = (a) => { const s = [...a].sort((x, y) => x - y); return { min: s[0], med: s[Math.floor(s.length / 2)], max: s[s.length - 1] }; };
console.log("STAB|reads vanilla:", JSON.stringify(stats(reads.vanilla)), "fork:", JSON.stringify(stats(reads.fork)));
console.log("STAB|tiny vanilla:", JSON.stringify(stats(tinys.vanilla)), "fork-legacy:", JSON.stringify(stats(tinys.fork)));
