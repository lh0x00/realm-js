// Encrypted commit cost vs writeout volume: flat => per-commit structure dominates;
// scaling => crypto-volume dominates. Decisive decomposition probe.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "Item", properties: { id: "int", payload: "string" }, primaryKey: "id" }];
const key = new Uint8Array(64).fill(7);
function probe(enc, payloadSize, n = 200) {
  const p = `/tmp/encsc-${enc}-${payloadSize}.realm`;
  for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
  const r = new Realm({ path: p, schema, ...(enc ? { encryptionKey: key } : {}) });
  const payload = "x".repeat(payloadSize);
  const t = performance.now();
  for (let i = 0; i < n; i++) r.write(() => r.create("Item", { id: i, payload }));
  const perCommit = (performance.now() - t) / n;
  r.close();
  return +perCommit.toFixed(3);
}
const out = {};
for (const size of [60, 2000, 16000]) {
  out["plain_" + size] = probe(false, size);
  out["enc_" + size] = probe(true, size);
}
fs.writeSync(1, JSON.stringify(out) + "\n");
process.exit(0);
