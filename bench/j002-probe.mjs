// J-002 feasibility probe: is bulk ingestion boundary-bound or writeout-bound?
// Compare create cost: full-property POJO vs minimal creation, per object in batch.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "I", properties: { id: "int", a: "string?", b: "string?", c: "int?", d: "double?", e: "bool?", f: "string?" }, primaryKey: "id" }];
function probe(label, createFn) {
  const p = `/tmp/j002-${label}.realm`;
  for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
  const r = new Realm({ path: p, schema });
  let id = 0;
  const N = 4000;
  const t = performance.now();
  for (let batch = 0; batch < 20; batch++) {
    r.write(() => { for (let k = 0; k < N / 20; k++) createFn(r, id++); });
  }
  const perObj = (performance.now() - t) / N;
  r.close();
  return +perObj.toFixed(4);
}
// 6-property POJO — realistic ingestion shape
const full = probe("full", (r, id) => r.create("I", { id, a: "alpha" + id, b: "beta" + id, c: id * 2, d: id * 1.5, e: id % 2 === 0, f: "gamma" }));
// primary-key-only — near-minimal boundary work per object
const minimal = probe("minimal", (r, id) => r.create("I", { id }));
// pre-constructed object reuse — same object shape inserted repeatedly (crossing cost identical but JS-side allocation amortized)
const tmpl = { id: 0, a: "alpha", b: "beta", c: 1, d: 1.5, e: true, f: "gamma" };
const reused = probe("reused", (r, id) => { tmpl.id = id; r.create("I", tmpl); });
fs.writeSync(1, JSON.stringify({ fullMsPerObj: full, minimalMsPerObj: minimal, reusedMsPerObj: reused,
  boundaryShareEstimate: +((full - minimal) / full).toFixed(2) }) + "\n");
process.exit(0);
