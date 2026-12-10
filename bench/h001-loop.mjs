// query-heavy loop for CPU profiling — mixed query shapes on 100k objects
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "Q", properties: { id: "int", num: "int", numIdx: { type: "int", indexed: true }, str: "string", strIdx: { type: "string", indexed: true } }, primaryKey: "id" }];
const p = "/tmp/h001prof.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const r = new Realm({ path: p, schema });
if (r.objects("Q").length < 100000) {
  for (let b = 0; b < 20; b++) r.write(() => { for (let i = b * 5000; i < (b + 1) * 5000; i++) r.create("Q", { id: i, num: i % 1000, numIdx: i % 1000, str: "s" + (i % 500), strIdx: "s" + (i % 500) }); });
}
console.error("seeded, starting query loop");
const tEnd = Date.now() + 30000;
while (Date.now() < tEnd) {
  // scan-heavy mix: the expensive shapes that dominate CPU
  r.objects("Q").filtered("str CONTAINS 's4'").length;
  r.objects("Q").filtered("num == 500").length;
  r.objects("Q").filtered("strIdx CONTAINS[c] 'S4'").length;
}
r.close();
process.exit(0);
