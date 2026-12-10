// write-heavy loop for allocation profiling
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "W", properties: { id: "int", s: "string", n: "double", b: "bool" }, primaryKey: "id" }];
const p = "/tmp/i001.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const r = new Realm({ path: p, schema });
const tEnd = Date.now() + 30000;
let i = 0;
while (Date.now() < tEnd) {
  r.write(() => {
    for (let k = 0; k < 20; k++) r.create("W", { id: i++, s: "str" + i, n: i * 1.5, b: i % 2 === 0 });
  });
}
console.error("objects written:", i);
r.close();
process.exit(0);
