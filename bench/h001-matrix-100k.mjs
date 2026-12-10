// H-001 query baseline matrix — ratio-based measurement (noise-resistant within single run).
// Fixture: 10k objects, mixed indexed/non-indexed fields.
import Realm from "realm";
import fs from "node:fs";
const p = "/tmp/h001-100k.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const schema = [{
  name: "Rec",
  properties: {
    id: "int",           // primary key — indexed
    idxNum: { type: "int", indexed: true },
    plainNum: "int",
    idxStr: { type: "string", indexed: true },
    plainStr: "string",
    ts: "int",
  },
  primaryKey: "id",
}];
const r = new Realm({ path: p, schema });
for (let batch = 0; batch < 20; batch++) r.write(() => {
  for (let i = batch * 5000; i < (batch + 1) * 5000; i++) {
    r.create("Rec", {
      id: i, idxNum: i % 100, plainNum: i % 100,
      idxStr: "s" + (i % 200), plainStr: "s" + (i % 200), ts: i,
    });
  }
});
function bench(name, fn, iters = 15) {
  fn(); // warm
  const times = [];
  for (let k = 0; k < iters; k++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  return { p50: +times[Math.floor(times.length / 2)].toFixed(3), min: +times[0].toFixed(3) };
}
const out = {};
// baseline op: full objects() materialize count
out.fullScanCount = bench("full", () => r.objects("Rec").length);
// indexed equality (100 matches of 10k)
out.indexedEquality = bench("ie", () => r.objects("Rec").filtered("idxNum = 42").length);
// non-indexed equality (100 matches)
out.scanEquality = bench("se", () => r.objects("Rec").filtered("plainNum = 42").length);
// indexed string equality (50 matches)
out.indexedStrEq = bench("ise", () => r.objects("Rec").filtered("idxStr = 's42'").length);
out.scanStrEq = bench("sse", () => r.objects("Rec").filtered("plainStr = 's42'").length);
// string contains case-sensitive vs insensitive
out.containsCS = bench("ccs", () => r.objects("Rec").filtered("plainStr CONTAINS 's4'").length);
out.containsCI = bench("cci", () => r.objects("Rec").filtered("plainStr CONTAINS[c] 'S4'").length);
out.containsCSidx = bench("ccsi", () => r.objects("Rec").filtered("idxStr CONTAINS 's4'").length);
// range query
out.rangeScan = bench("rs", () => r.objects("Rec").filtered("plainNum > 50 AND plainNum < 60").length);
// sorted evaluation full
out.sortedFull = bench("sf", () => { const x = r.objects("Rec").sorted("plainNum"); return x.length; });
// chained predicates
out.chained = bench("ch", () => r.objects("Rec").filtered("idxNum = 42 AND plainStr = 's42' AND ts > 100").length);
// OR-heavy
out.orHeavy = bench("or", () => r.objects("Rec").filtered("plainNum = 1 OR plainNum = 2 OR plainNum = 3 OR plainNum = 4").length);
// pk lookup
out.pkLookup = bench("pk", () => { let s = 0; for (let i = 0; i < 100; i++) { const o = r.objectForPrimaryKey("Rec", i * 100); s += o ? 1 : 0; } return s; });
fs.writeSync(1, JSON.stringify(out, null, 1) + "\n");
r.close();
process.exit(0);
