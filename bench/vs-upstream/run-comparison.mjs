// Vanilla-vs-fork comparison orchestrator.
// Configs: vanilla npm release, fork legacy protocol, fork minimal2 protocol.
// Interleaved trials to cancel machine-state drift; medians aggregated; comparison table printed.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const WL = path.join(here, "workload.mjs");
const FORK = path.resolve(here, "../../packages/realm/dist/platform/node/index.js");
const VANILLA = path.join(here, "node_modules/realm/dist/platform/node/index.js");

const configs = [
  { label: "vanilla", mod: VANILLA, env: {} },
  { label: "fork-legacy", mod: FORK, env: {} },
  { label: "fork-minimal2", mod: FORK, env: { REALM_SYNC_PROTOCOL: "minimal2" } },
];

const TRIALS = 3;
const results = {};
for (const c of configs) results[c.label] = [];

for (let t = 0; t < TRIALS; t++) {
  for (const c of configs) {
    const r = spawnSync("node", [WL, c.mod, c.label], {
      env: { ...process.env, ...c.env },
      encoding: "utf8",
      timeout: 180000,
    });
    const line = (r.stdout || "").split("\n").find((l) => l.startsWith("CMPJSON|"));
    if (!line) {
      console.error(`${c.label} trial ${t}: FAILED — ${(r.stderr || "").slice(0, 200)}`);
      continue;
    }
    results[c.label].push(JSON.parse(line.slice(8)));
  }
}

const med = (arr) => arr.sort((a, b) => a - b)[Math.floor(arr.length / 2)];
const pick = (label, fn) => med(results[label].map(fn).filter((x) => x != null));

const rows = [];
function row(name, extract, unit, lowerBetter = true) {
  const v = pick("vanilla", extract);
  const fl = pick("fork-legacy", extract);
  const fm = pick("fork-minimal2", extract);
  if (v == null || fl == null || fm == null) { rows.push([name, "n/a"]); return; }
  const ratioLM = v / fm;
  rows.push([name, v, fl, fm, unit, ratioLM]);
}

row("tiny commit (med ms)", (r) => r.tinyCommitMs?.med, "ms");
row("batch-20 commit (med ms)", (r) => r.batch20Ms?.med, "ms");
row("encrypted tiny commit (med ms)", (r) => r.encTinyMs?.med, "ms");
row("bulk insert (objs/sec)", (r) => r.bulkInsertPerSec, "/s", false);
row("read throughput (reads/sec)", (r) => r.readPerSec, "/s", false);

console.log("\n=== vanilla upstream 12.15.0 vs patched fork (same machine, interleaved) ===\n");
for (const r of rows) {
  if (r[1] === "n/a") { console.log(`${r[0]}: insufficient data`); continue; }
  const [name, v, fl, fm, unit, ratio] = r;
  const fmt = (x) => (x > 100 ? Math.round(x).toLocaleString() : x.toFixed(2));
  console.log(`${name}:`);
  console.log(`  vanilla ${fmt(v)}${unit} | fork-legacy ${fmt(fl)}${unit} | fork-minimal2 ${fmt(fm)}${unit}`);
  const isTime = unit === "ms";
  const improvement = isTime ? v / fm : fm / v;
  console.log(`  → minimal2 vs vanilla: ${improvement.toFixed(2)}× ${isTime ? "faster" : "better"} | legacy-vs-vanilla regression check: ${(isTime ? v / fl : fl / v).toFixed(2)}×`);
}
