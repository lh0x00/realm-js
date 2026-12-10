// P-009 validation: compaction works + data intact + dir sync doesn't break the flow
import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
fs.rmSync('/tmp/cmp9.realm', { force: true }); fs.rmSync('/tmp/cmp9.realm.lock', { force: true });
fs.rmSync('/tmp/cmp9.realm.management', { recursive: true, force: true });
const realm = new Realm({ path: '/tmp/cmp9.realm', schema });
// create churn: write + delete to make compaction meaningful
realm.write(() => { for (let i = 0; i < 2000; i++) realm.create('Item', { id: i, value: 'x'.repeat(100) }); });
realm.write(() => { for (let i = 0; i < 1500; i++) realm.delete(realm.objectForPrimaryKey('Item', i)); });
const sizeBefore = fs.statSync('/tmp/cmp9.realm').size;
const compacted = realm.compact();
const sizeAfter = fs.statSync('/tmp/cmp9.realm').size;
// verify integrity after compaction
let intact = 0;
for (let i = 1500; i < 2000; i++) if (realm.objectForPrimaryKey('Item', i)) intact++;
console.log(`compact=${compacted} size ${sizeBefore} -> ${sizeAfter} intact=${intact}/500`);
// write after compaction still works
realm.write(() => realm.create('Item', { id: 9999, value: 'post-compact' }));
console.log('post-compact write ok:', !!realm.objectForPrimaryKey('Item', 9999));
realm.close();
// reopen works
const r2 = new Realm({ path: '/tmp/cmp9.realm', schema });
console.log('reopen ok, count =', r2.objects('Item').length);
r2.close();
process.exit(compacted && intact === 500 ? 0 : 1);
