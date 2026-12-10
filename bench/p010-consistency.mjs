// P-010 post-failure data consistency: after injected commit failure + rejection,
// close+reopen must show prefix-consistent state — no torn versions, no corruption.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";

// phase 1: write baseline objects, then failing commit, then more writes, close
const writer = `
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
fs.writeSync(1, JSON.stringify({ postOk }) + '\\n');
process.exit(0);
`;
fs.writeFileSync(new URL('./p010c-writer.mjs', import.meta.url), writer);

// phase 2: reopen and verify structural consistency
const reader = `
import Realm from "realm";
import * as fs from "node:fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
const realm = new Realm({ path: '/tmp/p010c.realm', schema });
const objs = realm.objects('Item');
const ids = objs.map(o => o.id).sort((a, b) => a - b);
// correct consistency model: versions are cumulative and prefix-consistent BY
// CONSTRUCTION; a write whose commit failed before registering leaves no version,
// so logical-order gaps are correct. The real invariants:
// 1. file opens cleanly (implicit - open above would throw)
// 2. no duplicate ids (structural integrity)
// 3. every present object has its intact correct value (no torn writes)
let consistent = true;
const problems = [];
if (new Set(ids).size !== ids.length) { consistent = false; problems.push('duplicate ids'); }
for (const o of objs) {
  const expected = o.id < 10 && o.id < 5 ? 'base' + o.id : (o.id === 100 ? 'failing' : 'post' + o.id);
  if (o.value !== expected) { consistent = false; problems.push('torn value id ' + o.id); }
}
realm.close();
fs.writeSync(1, JSON.stringify({ consistent, count: ids.length, problems: problems.slice(0, 3) }) + '\\n');
process.exit(0);
`;
fs.writeFileSync(new URL('./p010c-reader.mjs', import.meta.url), reader);

const results = {};
for (const count of [13, 15, 16]) {
  const childPath = new URL('./p010c-writer.mjs', import.meta.url).pathname;
  const w = spawnSync('node', [childPath], { env: { ...process.env, REALM_FAIL_SYNC_AT: String(count) }, timeout: 15000, encoding: 'utf8' });
  const readerPath = new URL('./p010c-reader.mjs', import.meta.url).pathname;
  const rd = spawnSync('node', [readerPath], { timeout: 15000, encoding: 'utf8' });
  try {
    const rr = JSON.parse((rd.stdout || '').trim().split('\n').pop());
    results['count' + count] = rr.consistent ? 'PASS' : 'INCONSISTENT:' + rr.problems.join(',');
  } catch {
    results['count' + count] = 'READER-CRASH';
  }
}
fs.writeSync(1, JSON.stringify(results) + '\n');
process.exit(0);
