// sustained encrypted-write loop for sampling
import Realm from "realm";
import * as fs from "node:fs";
for (const s of ['', '.lock', '.management']) fs.rmSync('/tmp/g002crypto.realm' + s, { force: true, recursive: true });
const schema = [{ name: 'T', properties: { id: 'int', v: 'string' }, primaryKey: 'id' }];
const key = new Uint8Array(64).fill(5);
const r = new Realm({ path: '/tmp/g002crypto.realm', schema, encryptionKey: key });
r.write(() => { for (let i = 0; i < 2000; i++) r.create('T', { id: i, v: 'x'.repeat(200) }); });
console.log('PID', process.pid);
const deadline = Date.now() + 20000;
let n = 0;
while (Date.now() < deadline) {
  r.write(() => { for (let k = 0; k < 5; k++) r.objectForPrimaryKey('T', (n*5+k) % 2000).v = 'y'.repeat(200); });
  n++;
}
console.log('commits', n);
r.close();
