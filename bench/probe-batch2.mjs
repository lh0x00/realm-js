import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
fs.rmSync('/tmp/pb2.realm', { force: true }); fs.rmSync('/tmp/pb2.realm.lock', { force: true });
fs.rmSync('/tmp/pb2.realm.management', { recursive: true, force: true });
const realm = new Realm({ path: '/tmp/pb2.realm', schema });
// pre-grow file with 5000 objects in one write, then delete them — file stays large
realm.write(() => {
  for (let i = 0; i < 5000; i++) realm.create('Item', { id: i, value: 'pregrow-padding-padding' });
});
realm.write(() => { realm.objects('Item').forEach(o => o.value = 'shorter'); });
console.log("PREGROWN");
// now measure the probe commits
const promises = [];
for (let i = 0; i < 20; i++) {
  promises.push(realm.writeAsync(() => realm.create('Item', { id: 100000 + i, value: 'x' })));
}
await Promise.all(promises);
console.log("PROBE-DONE");
realm.close();
process.exit(0);
