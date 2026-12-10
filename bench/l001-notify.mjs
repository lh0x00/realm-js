// L-001 — notification delivery latency: write-commit -> listener invocation.
import Realm from "realm";
import fs from "node:fs";
const p = "/tmp/l001.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const schema = [{ name: "Rec", properties: { id: "int", v: "int" }, primaryKey: "id" }];
const r = new Realm({ path: p, schema });
r.write(() => { for (let i = 0; i < 1000; i++) r.create("Rec", { id: i, v: i }); });
let resolveDone;
const lat = [];
let writes = 0;
const obj = r.objects("Rec");
let writeTime = 0;
obj.addListener(() => { lat.push(performance.now() - writeTime); if (resolveDone) resolveDone(); });
await new Promise(res => setTimeout(res, 100)); // let listener registration settle
async function round() {
  writeTime = performance.now();
  const done = new Promise(res => { resolveDone = res; });
  r.write(() => { const o = r.objectForPrimaryKey("Rec", writes % 1000); o.v += 1; });
  writes++;
  await done;
}
for (let k = 0; k < 30; k++) await round();
lat.sort((a, b) => a - b);
const out = {
  notifyLatencyMs_p50: +lat[Math.floor(lat.length / 2)].toFixed(3),
  notifyLatencyMs_min: +lat[0].toFixed(3),
  notifyLatencyMs_max: +lat[lat.length - 1].toFixed(3),
  rounds: lat.length,
};
fs.writeSync(1, JSON.stringify(out) + "\n");
r.close();
process.exit(0);
