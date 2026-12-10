// J-005 validation: correctness parity vs per-property access + perf measurement.
import Realm from "realm";
import fs from "node:fs";

let pass = 0, fail = 0;
function check(name, cond, detail = "") {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, detail); }
}

const p = "/tmp/pv-test.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}

const schema = [
  { name: "Child", properties: { id: "int", tag: "string" }, primaryKey: "id" },
  {
    name: "Rec",
    properties: {
      id: "int", num: "int", str: "string", flag: "bool", val: "double",
      date: "date", opt: "string?", child: "Child?",
    },
    primaryKey: "id",
  },
];
const r = new Realm({ path: p, schema });
r.write(() => {
  for (let i = 0; i < 1000; i++) {
    const child = i % 3 === 0 ? r.create("Child", { id: i, tag: "t" + i }) : null;
    r.create("Rec", {
      id: i, num: i * 2, str: "s" + i, flag: i % 2 === 0, val: i * 1.5,
      date: new Date(1700000000000 + i * 1000), opt: i % 4 === 0 ? null : "o" + i, child,
    });
  }
});

const results = r.objects("Rec");

// 1. shape + row count
const rows = results.plainValues(["id", "num", "str", "flag", "val", "date", "opt"]);
check("row count", rows.length === 1000, "got " + rows.length);
check("row width = projection width", rows[0].length === 7, "got " + rows[0].length);

// 2. value parity vs per-property access for several rows/types
let parityOk = true;
let mismatch = "";
for (const idx of [0, 1, 3, 500, 999]) {
  const obj = results[idx];
  const row = rows[idx];
  const expect = [obj.id, obj.num, obj.str, obj.flag, obj.val, obj.date, obj.opt];
  for (let c = 0; c < 7; c++) {
    const a = row[c], b = expect[c];
    const same = (a instanceof Date && b instanceof Date) ? a.getTime() === b.getTime() : a === b;
    if (!same) { parityOk = false; mismatch = `row ${idx} col ${c}: ${a} vs ${b}`; break; }
  }
  if (!parityOk) break;
}
check("scalar parity vs per-property", parityOk, mismatch);

// 3. object-link columns rejected (v1 documented cut)
let linkThrew = false;
try { results.plainValues(["child"]); } catch { linkThrew = true; }
check("object-link property throws", linkThrew);

// 4. projection ordering
const proj = results.plainValues(["str", "id"]);
check("projection width", proj[0].length === 2);
check("projection order str-first", proj[1][0] === "s1" && proj[1][1] === 1, JSON.stringify(proj[1]));

// 5. static snapshot semantics — write after extraction does not affect rows
r.write(() => { r.objectForPrimaryKey("Rec", 0).str = "CHANGED"; });
check("snapshot isolation", rows[0][2] === "s0", rows[0][2]);

// 6. filtered+sorted results order preserved
const sorted = r.objects("Rec").filtered("num >= 1990").sorted("num", true);
const srows = sorted.plainValues(["num"]);
check("sorted order preserved", srows.length === 5 && srows[0][0] === 1998 && srows[4][0] === 1990, JSON.stringify(srows.map(x => x[0])));

// 7. collection column rejection
let threw = false;
try { results.plainValues(["nonexistent"]); } catch { threw = true; }
check("unknown property throws", threw);

// 8. primitive results path
// (objects of primitive type — skip if unsupported shape; optional)

// 9. perf comparison: bulk vs per-property on 1000 x 6 scalar fields
function bench(fn, iters = 30) {
  fn();
  const ts = [];
  for (let k = 0; k < iters; k++) { const t = performance.now(); fn(); ts.push(performance.now() - t); }
  ts.sort((a, b) => a - b);
  return +ts[Math.floor(ts.length / 2)].toFixed(3);
}
const fields = ["id", "num", "str", "flag", "val", "opt"];
const perProp = bench(() => {
  let s = 0;
  for (let i = 0; i < 1000; i++) {
    const o = results[i];
    s += o.num + o.str.length + (o.flag ? 1 : 0) + o.val + o.id + (o.opt ? 1 : 0);
  }
  return s;
});
const bulk = bench(() => {
  let s = 0;
  const rows2 = results.plainValues(fields);
  for (const row of rows2) s += row[1] + row[2].length + (row[3] ? 1 : 0) + row[4] + row[0] + (row[5] ? 1 : 0);
  return s;
});
console.log(JSON.stringify({ perPropertyMs: perProp, bulkMs: bulk, speedup: +(perProp / bulk).toFixed(2) }));
// perf as regression gate with noise tolerance: fail only if bulk is >20% slower
// (real regressions), not merely slower on a noisy machine — measurement still reported.
check("bulk not significantly slower than per-property", bulk < perProp * 1.2, `${bulk} vs ${perProp}`);

console.log(`\n${pass}/${pass + fail} PASS`);
r.close();
process.exit(fail > 0 ? 1 : 0);
