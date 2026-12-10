import Realm from "realm";
const path = process.argv[2];
const enc = process.argv[3] === 'true';
const maxResolved = parseInt(process.argv[4], 10); // highest RESOLVED-id seen before kill
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
const key = enc ? { encryptionKey: new Uint8Array(64).fill(7) } : {};
const realm = new Realm({ path, schema, ...key });
// every id in [0..maxResolved] must be present — they were all acknowledged post-durability
let missing = [];
for (let id = 0; id <= maxResolved; id++) {
  if (!realm.objectForPrimaryKey('Item', id)) missing.push(id);
}
const count = realm.objects('Item').length;
console.log(JSON.stringify({ maxResolved, count, missing: missing.length, sample: missing.slice(0, 5) }));
realm.close();
process.exit(missing.length ? 1 : 0);
