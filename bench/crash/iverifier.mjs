// instrumented verifier: progress markers to stderr (unbuffered-ish)
import * as fs from "fs";
const log = (m) => { fs.writeSync(2, `[${Date.now() % 100000}] ${m}\n`); };
const [dbPath, mode] = process.argv.slice(2);
log("verifier start");
const Realm = (await import("realm")).default;
log("realm module loaded");
const config = {
  path: dbPath,
  schema: [{ name: "Rec", primaryKey: "id", properties: { id: "int", payload: "string", crc: "int" } }],
};
if (mode === "enc") {
  const crypto = await import("crypto");
  config.encryptionKey = crypto.createHash("sha512").update("fixed-test-key").digest();
}
log("calling new Realm...");
const t0 = Date.now();
try {
  const realm = new Realm(config);
  log(`new Realm returned after ${Date.now() - t0}ms`);
  const objs = realm.objects("Rec");
  log(`objects() ok, scanning...`);
  let maxId = -1;
  const seen = new Set();
  for (const o of objs) { seen.add(o.id); if (o.id > maxId) maxId = o.id; }
  let contiguous = true;
  for (let i = 0; i <= maxId; i++) if (!seen.has(i)) { contiguous = false; break; }
  log(`scan done maxId=${maxId} contiguous=${contiguous} count=${objs.length}`);
  console.log(JSON.stringify({ opened: true, maxId, contiguous, count: objs.length }));
  realm.close();
  log("closed, exiting");
  process.exit(0);
} catch (e) {
  log(`ERROR: ${String(e && e.message || e).slice(0, 150)}`);
  console.log(JSON.stringify({ opened: false, error: String(e && e.message || e), maxId: -1, contiguous: false }));
  process.exit(1);
}
