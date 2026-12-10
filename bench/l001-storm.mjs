// L-001 storm characterization: commit bursts with active listeners — does
// notification delivery coalesce, queue, or drop? Measures callback count vs
// commit count and latency-under-storm.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "Rec", properties: { id: "int", v: "int" }, primaryKey: "id" }];
const p = "/tmp/l001storm.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const r = new Realm({ path: p, schema });
r.write(() => r.create("Rec", { id: 0, v: 0 }));
const obj = r.objectForPrimaryKey("Rec", 0);
let callbacks = 0, lastV = -1, maxLagMs = 0;
r.objects("Rec").addListener((results) => {
  callbacks++;
  lastV = results[0].v;
});
await new Promise(res => setTimeout(res, 150));
// storm: 50 rapid sequential commits
const t0 = performance.now();
for (let i = 1; i <= 50; i++) r.write(() => { obj.v = i; });
const stormMs = performance.now() - t0;
// let notifications drain
await new Promise(res => setTimeout(res, 1500));
const settled = lastV;
// measure tail latency: time from last commit to final callback delivery
fs.writeSync(1, JSON.stringify({
  commits: 50, stormMs: +stormMs.toFixed(1), callbacksDelivered: callbacks,
  coalescingRatio: +(callbacks / 50).toFixed(2), finalValueCorrect: settled === 50, lastSeenV: settled
}) + "\n");
r.close();
process.exit(0);
