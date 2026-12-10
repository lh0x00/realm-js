// tight encrypted tiny-commit loop for profiling
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "Item", properties: { id: "int", payload: "string" }, primaryKey: "id" }];
const p = "/tmp/enc-prof.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const r = new Realm({ path: p, schema, encryptionKey: new Uint8Array(64).fill(7) });
const tEnd = Date.now() + 30000;
let i = 0;
while (Date.now() < tEnd) { r.write(() => r.create("Item", { id: i++, payload: "x".repeat(60) })); }
console.error("commits done:", i);
r.close();
process.exit(0);
