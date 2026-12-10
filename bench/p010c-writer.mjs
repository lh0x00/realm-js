
import Realm from "realm";
import * as fs from "node:fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
for (const s of ['', '.lock', '.management']) fs.rmSync('/tmp/p010c.realm' + s, { force: true, recursive: true });
const realm = new Realm({ path: '/tmp/p010c.realm', schema });
// baseline: 5 objects committed in separate durable writes
for (let i = 0; i < 5; i++) {
  try { await realm.writeAsync(() => realm.create('Item', { id: i, value: 'base' + i })); } catch {}
}
// failing commit — id 100 may-or-may-not be durable (maybe-committed semantics)
try { await realm.writeAsync(() => realm.create('Item', { id: 100, value: 'failing' })); } catch {}
// post-failure writes — must either work or reject, never hang
let postOk = 0;
for (let i = 10; i < 15; i++) {
  try { await realm.writeAsync(() => realm.create('Item', { id: i, value: 'post' + i })); postOk++; } catch {}
}
try { realm.close(); } catch {}
fs.writeSync(1, JSON.stringify({ postOk }) + '\n');
process.exit(0);
