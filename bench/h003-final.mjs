// H-003/H-004 supplementary gaps: case-insensitive equality index behavior + re-evaluation scaling.
import Realm from "realm";
import fs from "node:fs";
const p = "/tmp/h003.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const schema = [{ name: "Rec", properties: { id: "int", idxStr: { type: "string", indexed: true }, plainStr: "string", num: "int" }, primaryKey: "id" }];
const r = new Realm({ path: p, schema });
for (let b = 0; b < 20; b++) r.write(() => {
  for (let i = b * 5000; i < (b + 1) * 5000; i++) r.create("Rec", { id: i, idxStr: "S" + (i % 200), plainStr: "S" + (i % 200), num: i % 100 });
});
function bench(fn, iters = 15) {
  fn();
  const ts = [];
  for (let k = 0; k < iters; k++) { const t = performance.now(); fn(); ts.push(performance.now() - t); }
  ts.sort((a, b) => a - b);
  return +(ts[Math.floor(ts.length / 2)] * 1000).toFixed(1);
}
const out = {};
// H-003 gap: case-insensitive EQUALITY on indexed vs non-indexed string column
out.idxStrEqCS_us = bench(() => r.objects("Rec").filtered("idxStr = 's42'").length);   // case-sensitive on indexed (baseline)
out.idxStrEqCI_us = bench(() => r.objects("Rec").filtered("idxStr =[c] 's42'").length); // CI on indexed
out.plainStrEqCI_us = bench(() => r.objects("Rec").filtered("plainStr =[c] 's42'").length); // CI on plain
// H-004: re-evaluation cost vs result-set size — query shapes returning few vs many
out.reEvalFew_us = bench(() => r.objects("Rec").filtered("num = 42").length);       // 1000/100k match
out.reEvalMany_us = bench(() => r.objects("Rec").filtered("num > 10").length);      // ~89k/100k match
fs.writeSync(1, JSON.stringify(out) + "\n");
r.close();
process.exit(0);
