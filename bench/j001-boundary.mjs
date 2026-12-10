// J-001 — JS<->native boundary cost per property access, Node leg.
import Realm from "realm";
import fs from "node:fs";
const p = "/tmp/j001.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const schema = [{ name: "Rec", properties: { id: "int", num: "int", str: "string", flag: "bool", val: "double" }, primaryKey: "id" }];
const r = new Realm({ path: p, schema });
r.write(() => { for (let i = 0; i < 1000; i++) r.create("Rec", { id: i, num: i, str: "x".repeat(40), flag: true, val: 1.5 }); });
const objs = r.objects("Rec");
const arr = [];
for (let i = 0; i < 1000; i++) arr.push(objs[i]);
const jsObjects = arr.map(o => ({ num: 1, str: "x".repeat(40), flag: true, val: 1.5 }));
function bench(fn, iters = 30) {
  fn();
  const ts = [];
  for (let k = 0; k < iters; k++) { const t = performance.now(); fn(); ts.push(performance.now() - t); }
  ts.sort((a, b) => a - b);
  return ts[Math.floor(ts.length / 2)];
}
const N = 1000 * 10; // 10k accesses per iteration
const out = {};
out.realmIntPerAccess_ns = +(bench(() => { let s = 0; for (let k = 0; k < 10; k++) for (let i = 0; i < 1000; i++) s += arr[i].num; return s; }) / N * 1e6).toFixed(1);
out.realmStrPerAccess_ns = +(bench(() => { let s = 0; for (let k = 0; k < 10; k++) for (let i = 0; i < 1000; i++) s += arr[i].str.length; return s; }) / N * 1e6).toFixed(1);
out.realmBoolPerAccess_ns = +(bench(() => { let s = 0; for (let k = 0; k < 10; k++) for (let i = 0; i < 1000; i++) s += arr[i].flag ? 1 : 0; return s; }) / N * 1e6).toFixed(1);
out.jsObjPerAccess_ns = +(bench(() => { let s = 0; for (let k = 0; k < 10; k++) for (let i = 0; i < 1000; i++) s += jsObjects[i].num; return s; }) / N * 1e6).toFixed(1);
fs.writeSync(1, JSON.stringify(out, null, 1) + "\n");
r.close();
process.exit(0);
