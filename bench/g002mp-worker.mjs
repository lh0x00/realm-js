
import Realm from "realm";
import * as fs from "node:fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
const key = new Uint8Array(64).fill(7);
const role = process.env.WORKER_ROLE;
const realm = new Realm({ path: '/tmp/g002mp.realm', schema, encryptionKey: key });
const out = { errors: [], writes: 0, reads: 0 };
try {
  for (let round = 0; round < 15; round++) {
    // each worker writes its own objects then reads ALL objects (sees other worker's writes)
    realm.write(() => realm.create('Item', { id: (role === 'A' ? 1000 : 2000) + round, value: role + '-' + round }));
    out.writes++;
    const all = realm.objects('Item');
    for (const o of all) { const x = o.value; out.reads++; } // force decryption of every object
    // small delay to interleave with the other process
    const t = Date.now() + 20; while (Date.now() < t);
  }
} catch (e) {
  out.errors.push(String(e).slice(0, 100));
}
try { realm.close(); } catch (e) { out.errors.push('close: ' + String(e).slice(0, 60)); }
fs.writeSync(1, JSON.stringify(out) + '\n');
process.exit(0);
