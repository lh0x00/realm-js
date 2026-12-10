// G-002 multi-process correctness validation: two processes alternating writes
// to one encrypted file. If IV-cache coherence logic is wrong, external writes
// become invisible/stale -> HMAC failures, decryption errors, or corruption.
// PASS = all reads consistent, zero crypto errors, correct final state.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";

const worker = `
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
fs.writeSync(1, JSON.stringify(out) + '\\n');
process.exit(0);
`;
fs.writeFileSync(new URL('./g002mp-worker.mjs', import.meta.url), worker);

for (const s of ['', '.lock', '.management']) fs.rmSync('/tmp/g002mp.realm' + s, { force: true, recursive: true });
const workerPath = new URL('./g002mp-worker.mjs', import.meta.url).pathname;

// run two workers concurrently
import { spawn } from "node:child_process";
function runWorker(role) {
  return new Promise((resolve) => {
    const p = spawn('node', [workerPath], { env: { ...process.env, WORKER_ROLE: role }, encoding: 'utf8' });
    let stdout = '', stderr = '';
    p.stdout.on('data', d => stdout += d);
    p.stderr.on('data', d => stderr += d);
    p.on('close', (code) => resolve({ role, code, stdout: stdout.trim().split('\n').pop(), stderr: stderr.slice(0, 200) }));
    setTimeout(() => { try { p.kill('SIGKILL'); } catch {} resolve({ role, code: 'timeout', stdout, stderr: stderr.slice(0, 200) }); }, 30000);
  });
}
const [ra, rb] = await Promise.all([runWorker('A'), runWorker('B')]);

// verify final state
const verify = `
import Realm from "realm";
import * as fs from "node:fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
const key = new Uint8Array(64).fill(7);
const realm = new Realm({ path: '/tmp/g002mp.realm', schema, encryptionKey: key });
const all = realm.objects('Item');
let bad = 0;
for (const o of all) {
  const expectPrefix = o.id < 2000 ? 'A-' : 'B-';
  const expectNum = o.id < 2000 ? o.id - 1000 : o.id - 2000;
  if (o.value !== expectPrefix + expectNum) bad++;
}
fs.writeSync(1, JSON.stringify({ count: all.length, corrupted: bad }) + '\\n');
realm.close();
process.exit(0);
`;
fs.writeFileSync(new URL('./g002mp-verify.mjs', import.meta.url), verify);
const v = spawnSync('node', [new URL('./g002mp-verify.mjs', import.meta.url).pathname], { timeout: 15000, encoding: 'utf8' });

const result = {
  workerA: ra.stdout, workerB: rb.stdout,
  errors: [ra.stderr, rb.stderr].filter(s => s && s.length > 3).map(s => s.slice(0, 80)),
  finalState: (v.stdout || '').trim().split('\n').pop()
};
fs.writeSync(1, JSON.stringify(result, null, 1) + '\n');
process.exit(0);
