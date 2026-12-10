// writeAsync capability demo: fork pipelined durable writes vs vanilla sequential durable writes.
// Same logical workload, same per-write durability guarantee — vanilla pays full round per write.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import * as fs from "node:fs";
const here = path.dirname(fileURLToPath(import.meta.url));

if (process.env.CHILD) {
  const [mod, mode] = process.argv.slice(2);
  const Realm = (await import(mod)).default;
  const p = `/tmp/wa-demo-${process.pid}.realm`;
  for (const s of ["", ".lock", ".management"]) { try { fs.rmSync(p + s, { force: true, recursive: true }); } catch {} }
  const r = new Realm({ path: p, schema: [{ name: "T", properties: { id: "int", v: "string" }, primaryKey: "id" }] });
  r.write(() => { for (let i = 0; i < 500; i++) r.create("T", { id: i, v: "x".repeat(100) }); });
  const N = 400;
  const t0 = process.hrtime.bigint();
  if (mode === "async") {
    const ps = [];
    for (let i = 0; i < N; i++) ps.push(r.writeAsync(() => { r.objectForPrimaryKey("T", i % 500).v = "z".repeat(100); }));
    await Promise.all(ps);
  } else {
    for (let i = 0; i < N; i++) r.write(() => { r.objectForPrimaryKey("T", i % 500).v = "z".repeat(100); });
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`WAJ|${ms.toFixed(1)}`);
  r.close();
  process.exit(0);
}

const FORK = path.resolve(here, "../../packages/realm/dist/platform/node/index.js");
const VANILLA = path.join(here, "node_modules/realm/dist/platform/node/index.js");
const res = { vanillaSync: [], forkSync: [], forkAsync: [] };
for (let t = 0; t < 3; t++) {
  for (const [label, mod, mode] of [["vanillaSync", VANILLA, "sync"], ["forkSync", FORK, "sync"], ["forkAsync", FORK, "async"]]) {
    const r = spawnSync("node", [fileURLToPath(import.meta.url), mod, mode], { env: { ...process.env, CHILD: "1" }, encoding: "utf8", timeout: 120000 });
    const m = (r.stdout || "").match(/WAJ\|([\d.]+)/);
    if (m) res[label].push(parseFloat(m[1]));
    else console.error(label, "fail", (r.stderr || "").slice(0, 120));
  }
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const v = med(res.vanillaSync), fs2 = med(res.forkSync), fa = med(res.forkAsync);
console.log(`WAD|400 durable writes: vanilla-sync=${v?.toFixed(0)}ms fork-sync=${fs2?.toFixed(0)}ms fork-writeAsync=${fa?.toFixed(0)}ms → writeAsync speedup vs vanilla: ${(v / fa).toFixed(2)}×`);
