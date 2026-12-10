// Decisive: does writeAsync batching actually batch encrypted commits?
// barrier count per batch of 20 writeAsync commits tells: ~2-4 = batching works,
// ~40 = batching broken for encrypted.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "Item", properties: { id: "int", payload: "string" }, primaryKey: "id" }];
const key = new Uint8Array(64).fill(7);
const enc = process.env.ENC === "1";
const p = `/tmp/encbc-${enc}.realm`;
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const r = new Realm({ path: p, schema, ...(enc ? { encryptionKey: key } : {}) });
const promises = [];
for (let i = 0; i < 20; i++) {
  promises.push(r.writeAsync(() => r.create("Item", { id: i, payload: "x".repeat(60) })));
}
await Promise.all(promises);
r.close();
process.exit(0);
