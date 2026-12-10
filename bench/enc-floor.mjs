import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "Item", properties: { id: "int", payload: "string" }, primaryKey: "id" }];
const enc = process.env.ENC === "1";
const p = `/tmp/floor-${enc}.realm`;
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const r = new Realm({ path: p, schema, ...(enc ? { encryptionKey: new Uint8Array(64).fill(7) } : {}) });
for (let i = 0; i < 30; i++) r.write(() => r.create("Item", { id: i, payload: "x".repeat(60) }));
r.close();
process.exit(0);
