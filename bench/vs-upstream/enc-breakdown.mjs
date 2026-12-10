// Encrypted commit breakdown: vanilla (crash-unsafe) vs fork (correct) vs fork with PATCH 0013 disabled
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
const here = path.dirname(fileURLToPath(import.meta.url));
const WL = path.join(here, "workload.mjs");
const FORK = path.resolve(here, "../../packages/realm/dist/platform/node/index.js");
const VANILLA = path.join(here, "node_modules/realm/dist/platform/node/index.js");
const res = { vanilla: [], fork: [], fork_noopt: [] };
for (let t = 0; t < 4; t++) {
  for (const [label, mod, env] of [
    ["vanilla", VANILLA, {}],
    ["fork", FORK, {}],
    ["fork_noopt", FORK, { REALM_IV_CACHE_INVALIDATE_ALWAYS: "1" }],
  ]) {
    const r = spawnSync("node", [WL, mod, label], { env: { ...process.env, ...env }, encoding: "utf8", timeout: 180000 });
    const line = (r.stdout || "").split("\n").find((l) => l.startsWith("CMPJSON|"));
    if (line) res[label].push(JSON.parse(line.slice(8)).encTinyMs.med);
  }
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log(`ENCB|vanilla(unsafe)=${med(res.vanilla).toFixed(3)} fork-correct+opt=${med(res.fork).toFixed(3)} fork-correct-noopt=${med(res.fork_noopt).toFixed(3)}`);
