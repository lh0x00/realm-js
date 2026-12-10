// Parameterized workload — loads a specific realm implementation and measures core operations.
// Usage: node workload.mjs <realm-module-path> <label>
// Emits a single JSON line with all measurements. API surface limited to what vanilla 12.15.0 has.

const [realmPath, label] = process.argv.slice(2);
const Realm = (await import(realmPath)).default;
const fs = await import("node:fs");

function cleanup(p) {
  for (const s of ["", ".lock", ".management", ".note"]) {
    try { fs.rmSync(p + s, { force: true, recursive: true }); } catch {}
  }
}
const schema = [{ name: "T", properties: { id: "int", v: "string" }, primaryKey: "id" }];
const encKey = Buffer.alloc(64, 7);
const out = { label };

// --- 1. tiny-commit latency (single-object updates) ---
{
  const p = `/tmp/cmp-tiny-${process.pid}.realm`;
  cleanup(p);
  const r = new Realm({ path: p, schema });
  r.write(() => { for (let i = 0; i < 200; i++) r.create("T", { id: i, v: "x".repeat(100) }); });
  for (let i = 0; i < 20; i++) r.write(() => { r.objectForPrimaryKey("T", i % 200).v = "w".repeat(100); });
  const times = [];
  for (let i = 0; i < 150; i++) {
    const t0 = process.hrtime.bigint();
    r.write(() => { r.objectForPrimaryKey("T", i % 200).v = "z".repeat(100); });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  r.close();
  times.sort((a, b) => a - b);
  out.tinyCommitMs = { med: times[75], p10: times[15] };
  cleanup(p);
}

// --- 2. batch commit (20 writes per commit) ---
{
  const p = `/tmp/cmp-batch-${process.pid}.realm`;
  cleanup(p);
  const r = new Realm({ path: p, schema });
  r.write(() => { for (let i = 0; i < 200; i++) r.create("T", { id: i, v: "x".repeat(100) }); });
  const times = [];
  for (let i = 0; i < 60; i++) {
    const t0 = process.hrtime.bigint();
    r.write(() => { for (let j = 0; j < 20; j++) r.objectForPrimaryKey("T", (i * 20 + j) % 200).v = "y".repeat(100); });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  r.close();
  times.sort((a, b) => a - b);
  out.batch20Ms = { med: times[30] };
  cleanup(p);
}

// --- 3. encrypted tiny commits ---
{
  const p = `/tmp/cmp-enc-${process.pid}.realm`;
  cleanup(p);
  const r = new Realm({ path: p, schema, encryptionKey: encKey });
  r.write(() => { for (let i = 0; i < 200; i++) r.create("T", { id: i, v: "x".repeat(100) }); });
  for (let i = 0; i < 20; i++) r.write(() => { r.objectForPrimaryKey("T", i % 200).v = "w".repeat(100); });
  const times = [];
  for (let i = 0; i < 150; i++) {
    const t0 = process.hrtime.bigint();
    r.write(() => { r.objectForPrimaryKey("T", i % 200).v = "z".repeat(100); });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  r.close();
  times.sort((a, b) => a - b);
  out.encTinyMs = { med: times[75] };
  cleanup(p);
}

// --- 4. bulk insert throughput (objects/sec in grouped commits) ---
{
  const p = `/tmp/cmp-bulk-${process.pid}.realm`;
  cleanup(p);
  const r = new Realm({ path: p, schema });
  const t0 = process.hrtime.bigint();
  let n = 0;
  for (let c = 0; c < 50; c++) {
    r.write(() => { for (let j = 0; j < 200; j++) { r.create("T", { id: n++, v: "x".repeat(200) }); } });
  }
  const secs = Number(process.hrtime.bigint() - t0) / 1e9;
  r.close();
  out.bulkInsertPerSec = Math.round(n / secs);
  cleanup(p);
}

// --- 5. read/query throughput ---
{
  const p = `/tmp/cmp-read-${process.pid}.realm`;
  cleanup(p);
  const r = new Realm({ path: p, schema });
  r.write(() => { for (let i = 0; i < 2000; i++) r.create("T", { id: i, v: "x".repeat(100) }); });
  const t0 = process.hrtime.bigint();
  let sink = 0;
  for (let round = 0; round < 10; round++) {
    for (let i = 0; i < 2000; i++) {
      const o = r.objectForPrimaryKey("T", i);
      if (o) sink += o.v.length;
    }
  }
  const secs = Number(process.hrtime.bigint() - t0) / 1e9;
  r.close();
  out.readPerSec = Math.round(20000 / secs);
  cleanup(p);
}

console.log("CMPJSON|" + JSON.stringify(out));
process.exit(0);
