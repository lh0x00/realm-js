
import Realm from "realm";
import * as fs from "node:fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
const key = new Uint8Array(64).fill(7);
const realm = new Realm({ path: '/tmp/g002mp.realm', schema, encryptionKey: key });
const all = realm.objects('Item');
let bad = 0;
for (const o of all) {
  const expectPrefix = o.id < 2000 ? 'A-' : 'B-';
  const expectNum = o.id < 2000 ? o.id - 1000 : o.id - 2000;
  if (o.value !== expectPrefix + expectNum) bad++;
}
fs.writeSync(1, JSON.stringify({ count: all.length, corrupted: bad }) + '\n');
realm.close();
process.exit(0);
