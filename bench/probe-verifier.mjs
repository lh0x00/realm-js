// instrumented verifier: progress logging at each step
console.error("[P1] process started, importing realm...");
import Realm from "realm";
console.error("[P2] realm module loaded");
const dbPath = process.argv[2];
console.error("[P3] constructing Realm (sync)...");
const t0 = Date.now();
const realm = new Realm({
  path: dbPath,
  schema: [{ name: "Rec", primaryKey: "id", properties: { id: "int", payload: "string", crc: "int" } }],
});
console.error(`[P4] constructor returned after ${Date.now() - t0}ms`);
const objs = realm.objects("Rec");
console.error("[P5] objects obtained, scanning...");
console.error(`[P6] count=${objs.length}`);
realm.close();
console.error("[P7] closed, exiting");
process.exit(0);
