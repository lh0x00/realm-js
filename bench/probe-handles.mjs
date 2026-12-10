// What keeps the node event loop alive after realm.close()?
import Realm from "realm";
import * as fs from "fs";
const p = '/tmp/handles.realm';
fs.rmSync(p, { force: true }); fs.rmSync(p + '.lock', { force: true });
fs.rmSync(p + '.management', { recursive: true, force: true });
console.error("[1] opening...");
const realm = new Realm({ path: p, schema: [{ name: "Rec", primaryKey: "id", properties: { id: "int", payload: "string", crc: "int" } }] });
realm.write(() => realm.create("Rec", { id: 0, payload: "x", crc: 0 }));
console.error("[2] closing...");
realm.close();
console.error("[3] closed. active handles:");
const handles = process._getActiveHandles ? process._getActiveHandles() : [];
for (const h of handles) {
  console.error("  handle:", h.constructor?.name || typeof h, h.fd !== undefined ? `fd=${h.fd}` : "", h._isStdio ? "stdio" : "");
}
const reqs = process._getActiveRequests ? process._getActiveRequests() : [];
console.error("  active requests:", reqs.length);
// force gc if exposed
if (global.gc) { global.gc(); console.error("[4] after gc:"); const h2 = process._getActiveHandles(); console.error("  handles:", h2.map(h => h.constructor?.name).join(",") || "none"); }
console.error("[5] probe done — if process does not exit now, the above handles are why");
