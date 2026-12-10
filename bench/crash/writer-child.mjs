// Writer child: sequential commits, ACK after each write() returns.
import Realm from "realm";
import * as crypto from "crypto";
const [dbPath, mode, size] = process.argv.slice(2);
const config = {
  path: dbPath,
  schema: [{ name: "Rec", primaryKey: "id", properties: { id: "int", payload: "string", crc: "int" } }],
};
if (mode === "enc") config.encryptionKey = crypto.createHash("sha512").update("fixed-test-key").digest();
const payload = size === "large" ? "y".repeat(64 * 1024) : "x".repeat(32);
const realm = new Realm(config);
let id = 0;
// event-loop-yielding loop: tight for(;;) never flushes piped stdout
(function loop() {
  realm.write(() => {
    realm.create("Rec", { id, payload, crc: id % 65536 });
  });
  console.log(`ACK ${id}`);
  id++;
  setImmediate(loop);
})();
