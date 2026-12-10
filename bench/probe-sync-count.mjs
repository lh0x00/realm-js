import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
fs.rmSync('/tmp/psc.realm', { force: true }); fs.rmSync('/tmp/psc.realm.lock', { force: true });
fs.rmSync('/tmp/psc.realm.management', { recursive: true, force: true });
const realm = new Realm({ path: '/tmp/psc.realm', schema });
console.error = () => {}; // quiet
const promises = [];
for (let i = 0; i < 20; i++) {
  promises.push(realm.writeAsync(() => realm.create('Item', { id: i, value: 'x' })));
}
await Promise.all(promises);
realm.close();
console.log("DONE-20-WRITES");
process.exit(0);
