// Scale + width + edge-type validation.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const p = "/tmp/pv-scale.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const schema = [{
  name: "Wide",
  properties: {
    id: "int", a: "int", b: "int", c: "string", d: "string", e: "double",
    f: "double", g: "bool", h: "string", i: "int", j: "double", k: "string", l: "bool",
    oid: "objectId", uuid: "uuid", bin: "data", dec: "decimal128", mix: "mixed",
  },
  primaryKey: "id",
}];
const r = new Realm({ path: p, schema });
r.write(() => {
  for (let x = 0; x < 5000; x++) {
    r.create("Wide", {
      id: x, a: x, b: x * 2, c: "c" + x, d: "d" + x, e: x * 1.1, f: x * 2.2,
      g: x % 2 === 0, h: "h" + x, i: x * 3, j: x * 3.3, k: "k" + x, l: true,
      oid: new Realm.BSON.ObjectId(), uuid: new Realm.BSON.UUID(),
      bin: new ArrayBuffer(8), dec: new Realm.BSON.Decimal128("1.5"), mix: x % 2 ? "str" : 42,
    });
  }
});
const res = r.objects("Wide");
// edge-type parity check
const rows = res.plainValues(["oid", "uuid", "bin", "dec", "mix"]);
const o0 = res[0];
const row0 = rows[0];
console.log("oid type match:", row0[0] instanceof Realm.BSON.ObjectId, o0.oid instanceof Realm.BSON.ObjectId);
console.log("uuid match:", row0[1] instanceof Realm.BSON.UUID);
console.log("bin match:", row0[2] instanceof ArrayBuffer, row0[2]?.byteLength);
console.log("dec match:", row0[3] instanceof Realm.BSON.Decimal128);
console.log("mix parity:", row0[4], o0.mix, row0[4] === o0.mix);
// width scaling: 3/6/12 fields at 5000 rows
function bench(fn, iters = 20) {
  fn();
  const ts = [];
  for (let k = 0; k < iters; k++) { const t = performance.now(); fn(); ts.push(performance.now() - t); }
  ts.sort((a, b) => a - b);
  return +ts[Math.floor(ts.length / 2)].toFixed(2);
}
for (const w of [["a","b","c"], ["a","b","c","d","e","f"], ["a","b","c","d","e","f","g","h","i","j","k","l"]]) {
  const bt = bench(() => { const rows2 = res.plainValues(w); let s = 0; for (const row of rows2) s += row.length; return s; });
  const pt = bench(() => {
    let s = 0;
    for (let x = 0; x < 5000; x++) { const o = res[x]; for (const f of w) { const v = o[f]; s += typeof v === "number" ? v : 1; } }
    return s;
  });
  console.log(`width ${w.length}: bulk ${bt}ms perprop ${pt}ms speedup ${(pt / bt).toFixed(2)}x`);
}
r.close();
process.exit(0);
