// Encrypted writeAsync batching economics: per-commit amortized cost vs depth.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "Item", properties: { id: "int", payload: "string" }, primaryKey: "id" }];
async function probe(enc, depth) {
  const p = `/tmp/encb-${enc ? "enc" : "plain"}-${depth}.realm`;
  for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
  const r = new Realm({ path: p, schema, ...(enc ? { encryptionKey: new Uint8Array(64).fill(7) } : {}) });
  let id = 0;
  const t = performance.now();
  const promises = [];
  for (let i = 0; i < depth; i++) {
    promises.push(r.writeAsync(() => { r.create("Item", { id: id++, payload: "x".repeat(60) }); }));
  }
  await Promise.all(promises);
  const ms = performance.now() - t;
  r.close();
  return +(ms / depth).toFixed(3);
}
const out = {};
for (const depth of [20, 100]) {
  out["plain_d" + depth] = await probe(false, depth);
  out["enc_d" + depth] = await probe(true, depth);
}
fs.writeSync(1, JSON.stringify(out) + "\n");
process.exit(0);
