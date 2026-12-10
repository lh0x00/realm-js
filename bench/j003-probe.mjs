// J-003: copy-cost scaling for strings/binary across the boundary.
// If cost scales linearly with size at memcpy rates => copy path confirmed.
// Flat-to-size would suggest zero-copy. Compare against pure-JS reference.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "D", properties: { id: "int", s: "string", bin: "data" }, primaryKey: "id" }];
const p = "/tmp/j003.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const r = new Realm({ path: p, schema });
const sizes = [100, 10000, 1000000];
r.write(() => {
  sizes.forEach((sz, i) => r.create("D", { id: i, s: "x".repeat(sz), bin: new Uint8Array(sz).fill(65).buffer }));
});
const objs = r.objects("D");
function timeIt(fn, n = 30) {
  fn();
  const t = performance.now();
  for (let i = 0; i < n; i++) fn();
  return +((performance.now() - t) / n).toFixed(4);
}
const out = {};
sizes.forEach((sz, i) => {
  const obj = objs[i];
  const readStringMs = timeIt(() => { const x = obj.s; });
  const readBinMs = timeIt(() => { const x = obj.bin; });
  // JS reference: same-size string/index access + copy
  const jsStr = "x".repeat(sz);
  const jsCopyMs = timeIt(() => { const x = jsStr.slice(0); });
  out["sz" + sz] = { readStringMs, readBinMs, jsCopyMs };
});
fs.writeSync(1, JSON.stringify(out, null, 1) + "\n");
r.close();
process.exit(0);
