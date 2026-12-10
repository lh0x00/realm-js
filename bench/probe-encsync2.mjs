import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
const key = { encryptionKey: new Uint8Array(64).fill(7) };
const realm = new Realm({ path: '/tmp/esync.realm', schema, ...key });
// 20 update commits spread across the file — writeout touches multiple windows per commit
for (let c = 0; c < 20; c++) {
  realm.write(() => {
    for (let i = 0; i < 500; i += 100) {
      realm.objectForPrimaryKey('Item', i).value = 'y'.repeat(4096);
    }
  });
}
console.log("20 multi-window commits done");
process.exit(0);
