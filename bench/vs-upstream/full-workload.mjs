// Comprehensive multi-dimensional workload — vanilla vs fork comparison.
// Covers: queries (indexed/unindexed/string/sort/aggregate), link traversal,
// notifications latency, large transactions, deletes, payload scaling, mixed r/w,
// lifecycle (open/reopen/encrypted-open/compact), file size, memory.
const [realmPath, label] = process.argv.slice(2);
const Realm = (await import(realmPath)).default;
const fs = await import("node:fs");

function cleanup(p) {
  for (const s of ["", ".lock", ".management", ".note"]) {
    try { fs.rmSync(p + s, { force: true, recursive: true }); } catch {}
  }
}
const out = { label };
const schema = [
  { name: "Item", properties: { id: "int", cat: { type: "int", indexed: true }, name: "string", payload: "string", owner: "Owner?" }, primaryKey: "id" },
  { name: "Owner", properties: { id: "int", items: "Item[]" }, primaryKey: "id" },
];

// === SETUP: shared dataset 10k items in 500 owners ===
const p = `/tmp/full-${process.pid}.realm`;
cleanup(p);
const r = new Realm({ path: p, schema });
r.write(() => {
  for (let o = 0; o < 500; o++) r.create("Owner", { id: o, items: [] });
  for (let i = 0; i < 10000; i++) {
    const owner = r.objectForPrimaryKey("Owner", i % 500);
    r.create("Item", { id: i, cat: i % 20, name: "item-" + (i % 100), payload: "x".repeat(80), owner });
  }
});
out.fileSizeMB = +(fs.statSync(p).size / 1048576).toFixed(1);

// === READ DIMENSIONS ===
// 1. indexed equality query
{
  const t0 = process.hrtime.bigint();
  let sink = 0;
  for (let q = 0; q < 200; q++) { const res = r.objects("Item").filtered("cat = $0", q % 20); sink += res.length; }
  out.idxQueryMs = +(Number(process.hrtime.bigint() - t0) / 1e6 / 200).toFixed(3);
  out._sink = sink;
}
// 2. unindexed string query
{
  const t0 = process.hrtime.bigint();
  let sink = 0;
  for (let q = 0; q < 50; q++) { const res = r.objects("Item").filtered("name = $0", "item-" + (q % 100)); sink += res.length; }
  out.strQueryMs = +(Number(process.hrtime.bigint() - t0) / 1e6 / 50).toFixed(3);
}
// 3. sorted iteration (first 100 of sorted)
{
  const t0 = process.hrtime.bigint();
  for (let q = 0; q < 100; q++) {
    const res = r.objects("Item").sorted("id", true);
    let c = 0;
    for (const it of res) { if (++c >= 100) break; }
  }
  out.sortedIterMs = +(Number(process.hrtime.bigint() - t0) / 1e6 / 100).toFixed(3);
}
// 4. aggregation
{
  const t0 = process.hrtime.bigint();
  for (let q = 0; q < 100; q++) { r.objects("Item").filtered("cat = 3").sum("id"); r.objects("Item").avg("cat"); }
  out.aggregateMs = +(Number(process.hrtime.bigint() - t0) / 1e6 / 100).toFixed(3);
}
// 5. link traversal
{
  const t0 = process.hrtime.bigint();
  let sink = 0;
  for (let rep = 0; rep < 20; rep++) {
    for (let o = 0; o < 500; o++) {
      const owner = r.objectForPrimaryKey("Owner", o);
      for (const it of owner.items) sink += it.id;
    }
  }
  out.linkTraversalMs = +(Number(process.hrtime.bigint() - t0) / 1e6 / 20).toFixed(2);
  out._sink2 = sink;
}
// 6. notification latency (commit -> listener callback)
{
  const items = r.objects("Item");
  let resolver;
  const got = new Promise((res) => (resolver = res));
  items.addListener(() => { resolver(process.hrtime.bigint()); });
  await new Promise((res) => setTimeout(res, 50));
  const t0 = process.hrtime.bigint();
  r.write(() => { r.objectForPrimaryKey("Item", 0).name = "trigger"; });
  const t1 = await got;
  out.notifyLatencyMs = +(Number(t1 - t0) / 1e6).toFixed(3);
}
r.close();

// === WRITE DIMENSIONS (fresh file) ===
cleanup(p);
const r2 = new Realm({ path: p, schema });
// 7. large single transaction (5k objects one commit)
{
  const times = [];
  for (let t = 0; t < 3; t++) {
    const base = t * 5000;
    const t0 = process.hrtime.bigint();
    r2.write(() => { for (let i = 0; i < 5000; i++) r2.create("Item", { id: base + i, cat: i % 20, name: "n" + i, payload: "x".repeat(80) }); });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  out.largeTxnMs = +times.sort((a, b) => a - b)[1].toFixed(1);
}
// 8. delete throughput
{
  const t0 = process.hrtime.bigint();
  let n = 0;
  for (let c = 0; c < 50; c++) {
    r2.write(() => { for (let j = 0; j < 50; j++) { const it = r2.objectForPrimaryKey("Item", c * 50 + j); if (it) { r2.delete(it); n++; } } });
  }
  out.deletePerSec = Math.round(n / (Number(process.hrtime.bigint() - t0) / 1e9));
}
// 9. large payload writes (20KB strings)
{
  for (let i = 0; i < 50; i++) r2.write(() => r2.create("Item", { id: 20000 + i, cat: 0, name: "big", payload: "x".repeat(80) }));
  const big = "y".repeat(20000);
  const times = [];
  for (let i = 0; i < 40; i++) {
    const t0 = process.hrtime.bigint();
    r2.write(() => { r2.objectForPrimaryKey("Item", 20000 + (i % 50)).payload = big; });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  times.sort((a, b) => a - b);
  out.largePayloadMs = +times[20].toFixed(2);
}
// 10. mixed workload 80/20 (read/write interleaved)
{
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 100; i++) {
    for (let j = 0; j < 4; j++) r2.objects("Item").filtered("cat = $0", (i + j) % 20).length;
    r2.write(() => { r2.objectForPrimaryKey("Item", 20000 + (i % 50)).name = "mix" + i; });
  }
  out.mixedMs = +(Number(process.hrtime.bigint() - t0) / 1e6 / 100).toFixed(2);
}
// memory after workload
out.rssMB = Math.round(process.memoryUsage().rss / 1048576);
r2.close();

// === LIFECYCLE DIMENSIONS ===
// 11. cold open (first open of existing file)
{
  const times = [];
  for (let i = 0; i < 5; i++) {
    const t0 = process.hrtime.bigint();
    const rr = new Realm({ path: p, schema });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    rr.close();
  }
  times.sort((a, b) => a - b);
  out.reopenMs = +times[2].toFixed(1);
}
// 12. compaction
{
  const rr = new Realm({ path: p, schema });
  const t0 = process.hrtime.bigint();
  rr.compact();
  out.compactMs = +(Number(process.hrtime.bigint() - t0) / 1e6).toFixed(1);
  rr.close();
  out.fileSizeAfterCompactMB = +(fs.statSync(p).size / 1048576).toFixed(1);
}
// 13. encrypted open time
{
  const ep = `/tmp/full-enc-${process.pid}.realm`;
  cleanup(ep);
  const key = Buffer.alloc(64, 7);
  const er = new Realm({ path: ep, schema, encryptionKey: key });
  er.write(() => { for (let i = 0; i < 2000; i++) er.create("Item", { id: i, cat: i % 20, name: "e" + i, payload: "x".repeat(80) }); });
  er.close();
  const times = [];
  for (let i = 0; i < 5; i++) {
    const t0 = process.hrtime.bigint();
    const rr = new Realm({ path: ep, schema, encryptionKey: key });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    rr.close();
  }
  times.sort((a, b) => a - b);
  out.encOpenMs = +times[2].toFixed(1);
  cleanup(ep);
}
cleanup(p);

console.log("FULLJSON|" + JSON.stringify(out));
process.exit(0);
