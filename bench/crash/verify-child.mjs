// Verifier child: open, scan, report JSON on last line.
import Realm from "realm";
import * as crypto from "crypto";
import { writeSync } from "fs";
// console.log is async on pipes; process.exit() would truncate it. Write synchronously.
function writeOut(s) { writeSync(1, s + "\n"); }
const [dbPath, mode] = process.argv.slice(2);
const config = {
  path: dbPath,
  schema: [{ name: "Rec", primaryKey: "id", properties: { id: "int", payload: "string", crc: "int" } }],
};
if (mode === "enc") config.encryptionKey = crypto.createHash("sha512").update("fixed-test-key").digest();
try {
  const realm = new Realm(config);
  const objs = realm.objects("Rec");
  let maxId = -1;
  const seen = new Set();
  for (const o of objs) { seen.add(o.id); if (o.id > maxId) maxId = o.id; }
  let contiguous = true;
  for (let i = 0; i <= maxId; i++) if (!seen.has(i)) { contiguous = false; break; }
  writeOut(JSON.stringify({ opened: true, maxId, contiguous, count: objs.length }));
  realm.close();
} catch (e) {
  writeOut(JSON.stringify({ opened: false, error: String(e && e.message || e), maxId: -1, contiguous: false }));
}
// M-003 resolution: realm-js keeps node event-loop handles referenced even after
// close() (upstream-known behavior, unrelated to crash recovery — verified: recovery
// completes correctly in <120ms in all cases). Without an explicit exit, this child
// never terminates and the matrix misreads it as an open stall.
process.exit(0);
