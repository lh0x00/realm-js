// Bulk-transfer verification: existing paths for getting object data into plain JS.
import Realm from "realm";
import fs from "node:fs";
const p = "/tmp/j001b.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const schema = [{ name: "Rec", properties: { id: "int", num: "int", str: "string", flag: "bool", val: "double" }, primaryKey: "id" }];
const r = new Realm({ path: p, schema });
r.write(() => { for (let i = 0; i < 1000; i++) r.create("Rec", { id: i, num: i, str: "x".repeat(40), flag: true, val: 1.5 }); });
const arr = [];
const objs = r.objects("Rec");
for (let i = 0; i < 1000; i++) arr.push(objs[i]);
function bench(fn, iters = 30) {
  fn();
  const ts = [];
  for (let k = 0; k < iters; k++) { const t = performance.now(); fn(); ts.push(performance.now() - t); }
  ts.sort((a, b) => a - b);
  return +ts[Math.floor(ts.length / 2)].toFixed(3);
}
const out = {};
// per-property manual extraction of 5 fields x 1000 objects
out.perProperty_ms = bench(() => { let s = 0; for (const o of arr) s += o.num + o.str.length + (o.flag ? 1 : 0) + o.val + o.id; return s; });
// toJSON bulk path
out.toJSON_ms = bench(() => { let s = 0; for (const o of arr) { const j = o.toJSON(); s += j.num; } return s; });
// objects() snapshot iteration cost alone
out.iterateOnly_ms = bench(() => { let s = 0; for (const o of arr) s += 1; return s; });
fs.writeSync(1, JSON.stringify(out) + "\n");
r.close();
process.exit(0);
