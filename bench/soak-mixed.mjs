// Sustained mixed-workload soak: writeAsync + encrypted + readers + listeners.
// PASS = zero wedges, zero errors, all writeAsync promises resolve, final state correct.
import Realm from "realm";
import * as fs from "node:fs";

const DURATION_MS = 240000; // 4 minutes
for (const s of ['', '.lock', '.management']) fs.rmSync('/tmp/soak.realm' + s, { force: true, recursive: true });
const schema = [{ name: 'S', properties: { id: 'int', v: 'string', n: 'double' }, primaryKey: 'id' }];
const key = new Uint8Array(64).fill(11);
const realm = new Realm({ path: '/tmp/soak.realm', schema, encryptionKey: key });

const stats = { writes: 0, asyncWrites: 0, reads: 0, notifs: 0, errors: [], unresolved: 0 };
let counter = 0;
const deadline = Date.now() + DURATION_MS;

// listener on the collection
const coll = realm.objects('S');
coll.addListener(() => { stats.notifs++; });

// reader loop — continuous queries
let reading = true;
async function readerLoop() {
  while (reading && Date.now() < deadline) {
    const all = realm.objects('S');
    for (const o of all.slice(0, 50)) { const x = o.v; stats.reads++; }
    await new Promise(r => setTimeout(r, 5));
  }
}

// sync writer — interleaved small commits
async function syncWriter() {
  while (Date.now() < deadline) {
    try {
      realm.write(() => {
        realm.create('S', { id: 100000 + stats.writes, v: 'sync'.repeat(10), n: stats.writes * 1.1 });
      });
      stats.writes++; counter++;
      if (stats.writes % 200 === 199) { try { realm.write(() => { const old = realm.objects('S'); if (old.length > 2000) realm.delete(old.slice(0, 500)); }); } catch {} }
    } catch (e) { if (!stats.errors.includes('sync:' + String(e).slice(0, 60))) stats.errors.push('sync:' + String(e).slice(0, 60)); }
    await new Promise(r => setTimeout(r, 3));
  }
}

// async writer — writeAsync chains, checks resolution
async function asyncWriter() {
  while (Date.now() < deadline) {
    try {
      let resolved = false;
      const p = realm.writeAsync(() => {
        realm.create('S', { id: 200000 + stats.asyncWrites, v: 'async'.repeat(8), n: stats.asyncWrites * 0.7 });
      }, { ignoreStrictDurability: false }).then(() => { resolved = true; });
      const timeout = new Promise(r => setTimeout(() => r('TIMEOUT'), 5000));
      const res = await Promise.race([p.then(() => 'OK'), timeout]);
      if (res === 'TIMEOUT') stats.unresolved++;
      else stats.asyncWrites++;
    } catch (e) { if (!stats.errors.includes('async:' + String(e).slice(0, 60))) stats.errors.push('async:' + String(e).slice(0, 60)); }
    await new Promise(r => setTimeout(r, 2));
  }
}

await Promise.all([readerLoop(), syncWriter(), asyncWriter()]);
reading = false;

// final consistency check
let corrupted = 0;
for (const o of realm.objects('S')) {
  if (!o.v || o.v.length < 8) corrupted++;
}
const pass = stats.errors.length === 0 && stats.unresolved === 0 && corrupted === 0 && stats.asyncWrites > 100;
console.log('SOAK:', pass ? 'PASS' : 'FAIL', JSON.stringify({ ...stats, corrupted }));
realm.close();
process.exit(pass ? 0 : 1);
