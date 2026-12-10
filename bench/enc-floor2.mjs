// Discriminating: enc_sync count in steady-state (no file growth) vs growth phase.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "Item", properties: { id: "int", payload: "string" }, primaryKey: "id" }];
const p = "/tmp/floor2.realm";
if (process.env.PREGROW === "1") for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const key = new Uint8Array(64).fill(7);
// pre-grow the file in pregrow mode only — measurement runs are separate processes
if (process.env.PREGROW === "1") {
  const r = new Realm({ path: p, schema, encryptionKey: key });
  r.write(() => { for (let i = 0; i < 3000; i++) r.create("Item", { id: i, payload: "x".repeat(200) }); });
  r.write(() => { const all = r.objects("Item"); r.delete(all.slice(0, 2900)); });
  r.close();
}
console.error("pregrown size KB:", Math.round(fs.statSync(p).size / 1024));
// steady-state phase: update existing objects — no growth
if (process.env.PREGROW !== "1") {
  const r = new Realm({ path: p, schema, encryptionKey: key });
  const objs = r.objects("Item");
  for (let i = 0; i < 30; i++) r.write(() => { objs[i % objs.length].payload = "y".repeat(200); });
  r.close();
}
process.exit(0);
