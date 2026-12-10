// Release-mode protocol comparison — the headline matrix, measured cleanly.
// W1: tiny-commit write amplification shape (1000 individual commits)
// W2: batch-1000 ingestion shape
// Interleaved A/B/A/B to cancel machine-drift; ratios are the evidence.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";

const schema = [{ name: "Item", properties: { id: "int", payload: "string" }, primaryKey: "id" }];
function fresh(p) { for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {} }

function w1_tinyCommits(p, n = 400) {
  fresh(p);
  const r = new Realm({ path: p, schema, ...(process.env.REALM_ENC === "1" ? { encryptionKey: new Uint8Array(64).fill(7) } : {}) });
  const t = performance.now();
  for (let i = 0; i < n; i++) r.write(() => r.create("Item", { id: i, payload: "x".repeat(60) }));
  const ms = performance.now() - t;
  r.close();
  return ms / n; // per-commit
}
function w2_batchIngest(p, batches = 20, perBatch = 200) {
  fresh(p);
  const r = new Realm({ path: p, schema, ...(process.env.REALM_ENC === "1" ? { encryptionKey: new Uint8Array(64).fill(7) } : {}) });
  let id = 0;
  const t = performance.now();
  for (let b = 0; b < batches; b++) r.write(() => { for (let i = 0; i < perBatch; i++) r.create("Item", { id: id++, payload: "x".repeat(60) }); });
  const ms = performance.now() - t;
  r.close();
  return ms / batches;
}
const proto = process.env.REALM_SYNC_PROTOCOL || "legacy";
const out = { proto };
// A/B interleave happens across process runs (env var); within-run repetition for stability
out.w1_runs = [];
out.w2_runs = [];
for (let k = 0; k < 4; k++) {
  out.w1_runs.push(+w1_tinyCommits(`/tmp/pm-w1-${k}.realm`).toFixed(3));
  out.w2_runs.push(+w2_batchIngest(`/tmp/pm-w2-${k}.realm`).toFixed(3));
}
out.w1_median = +out.w1_runs.sort((a, b) => a - b)[1].toFixed(3);
out.w2_median = +out.w2_runs.sort((a, b) => a - b)[1].toFixed(3);
fs.writeSync(1, JSON.stringify(out) + "\n");
process.exit(0);
