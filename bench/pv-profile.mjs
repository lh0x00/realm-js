// Width-scaling decomposition: per-cell marginal cost + fixed cost, bulk vs per-property.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const p = "/tmp/pv-test.realm";
const r = new Realm({ path: p });
const res = r.objects("Rec");
function bench(fn, iters = 40) {
  fn();
  const ts = [];
  for (let k = 0; k < iters; k++) { const t = performance.now(); fn(); ts.push(performance.now() - t); }
  ts.sort((a, b) => a - b);
  return +ts[Math.floor(ts.length / 2)].toFixed(3);
}
const widths = [["id"], ["id", "num", "str"], ["id", "num", "str", "flag", "val", "opt"]];
const bulkT = widths.map(w => bench(() => { const rows = res.plainValues(w); let s = 0; for (const row of rows) s += row.length; return s; }));
// per-property equivalents: access N props per object
const ppT = [
  bench(() => { let s = 0; for (let i = 0; i < 1000; i++) { const o = res[i]; s += o.id; } return s; }),
  bench(() => { let s = 0; for (let i = 0; i < 1000; i++) { const o = res[i]; s += o.id + o.num + o.str.length; } return s; }),
  bench(() => { let s = 0; for (let i = 0; i < 1000; i++) { const o = res[i]; s += o.id + o.num + o.str.length + (o.flag ? 1 : 0) + o.val + (o.opt ? 1 : 0); } return s; }),
];
console.log("bulk by width 1/3/6:", JSON.stringify(bulkT));
console.log("perprop by width 1/3/6:", JSON.stringify(ppT));
const slopeB = (bulkT[2] - bulkT[0]) / 5, slopeP = (ppT[2] - ppT[0]) / 5;
console.log("per-cell marginal us: bulk", +(slopeB * 1000 / 1000).toFixed(1), "perprop", +(slopeP * 1000 / 1000).toFixed(1));
console.log("fixed cost us (width-1 intercept approx): bulk", +(bulkT[0] * 1000).toFixed(0), "perprop", +(ppT[0] * 1000).toFixed(0));
r.close();
process.exit(0);
