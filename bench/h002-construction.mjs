// H-002 — query construction/parse cost vs execution cost.
import Realm from "realm";
import fs from "node:fs";
const p = "/tmp/h002.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const schema = [{ name: "Rec", properties: { id: "int", num: "int", str: "string" }, primaryKey: "id" }];
const r = new Realm({ path: p, schema });
r.write(() => { for (let i = 0; i < 10000; i++) r.create("Rec", { id: i, num: i % 100, str: "s" + (i % 200) }); });
function bench(fn, iters = 200) {
  fn();
  const ts = [];
  for (let k = 0; k < iters; k++) { const t = performance.now(); fn(); ts.push(performance.now() - t); }
  ts.sort((a, b) => a - b);
  return +(ts[Math.floor(ts.length / 2)] * 1000).toFixed(1); // microseconds
}
const pred = "num = 42 AND str = 's42'";
const out = {};
out.constructOnly_us = bench(() => { r.objects("Rec").filtered(pred); });          // parse+construct, no evaluation
out.constructEval_us = bench(() => { r.objects("Rec").filtered(pred).length; });   // parse+construct+evaluate
out.repeatSameObject_us = (() => { const q = r.objects("Rec").filtered(pred); return bench(() => q.length); })(); // cached re-eval
out.complexConstruct_us = bench(() => { r.objects("Rec").filtered("num = 1 OR num = 2 OR num = 3 OR (str = 's1' AND num > 5)"); });
out.baseObjects_us = bench(() => { r.objects("Rec"); });
fs.writeSync(1, JSON.stringify(out, null, 1) + "\n");
r.close();
process.exit(0);
