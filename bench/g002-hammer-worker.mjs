// aggressive concurrent-writer stress: no sleeps, tight write+read loop
import Realm from "realm";
import * as fs from "node:fs";
const schema = [{ name: 'H', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
const key = new Uint8Array(64).fill(9);
const role = process.env.WORKER_ROLE;
const base = { A: 0, B: 5000, C: 10000 }[role] ?? 15000;
const out = { errors: [], writes: 0, reads: 0 };
try {
  const realm = new Realm({ path: '/tmp/g002hammer.realm', schema, encryptionKey: key });
  for (let round = 0; round < 40; round++) {
    realm.write(() => realm.create('H', { id: base + round, value: role + round + '-payload'.repeat(3) }));
    out.writes++;
    // read back own + others' objects — forces decryption across externally-written pages
    const all = realm.objects('H');
    for (const o of all) { if (!o.value || o.value.length < 5) { out.errors.push('bad read at round ' + round); break; } out.reads++; }
  }
  realm.close();
} catch (e) { out.errors.push(String(e).slice(0, 120)); }
fs.writeSync(1, JSON.stringify(out) + '\n');
process.exit(0);
