// measure encrypted sync counts per commit — C-006 coalescing evidence
import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
const key = { encryptionKey: new Uint8Array(64).fill(7) };
fs.rmSync('/tmp/esync.realm', { force: true }); fs.rmSync('/tmp/esync.realm.lock', { force: true });
fs.rmSync('/tmp/esync.realm.management', { recursive: true, force: true });
const realm = new Realm({ path: '/tmp/esync.realm', schema, ...key });
// medium-size commits touching multiple windows: payload large enough that writeout spans windows
realm.write(() => { for (let i = 0; i < 500; i++) realm.create('Item', { id: i, value: 'x'.repeat(4096) }); });
console.log("seeded 500x4KB objects (file spans multiple windows)");
process.exit(0);
