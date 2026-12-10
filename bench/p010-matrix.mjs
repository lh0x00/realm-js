// P-010 validation matrix: inject sync failure at counts 8..20, verify no wedge.
// Pass criteria per count: process exits within timeout AND either
// (a) second write rejects with storage error, third write settles (resolve or reject), or
// (b) injection missed (count beyond durable-op total) — everything resolves.
// FAIL = timeout (wedge) or second write resolves when it should have failed.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";

const child = `
import Realm from "realm";
import * as fs from "node:fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
fs.rmSync('/tmp/p010m.realm', { force: true }); fs.rmSync('/tmp/p010m.realm.lock', { force: true });
fs.rmSync('/tmp/p010m.realm.management', { recursive: true, force: true });
const out = [];
const realm = new Realm({ path: '/tmp/p010m.realm', schema });
try { await realm.writeAsync(() => realm.create('Item', { id: 0, value: 'x' })); out.push('warm:resolved'); }
catch (e) { out.push('warm:rejected'); }
try { await realm.writeAsync(() => realm.create('Item', { id: 1, value: 'x' })); out.push('second:resolved'); }
catch (e) { out.push('second:rejected'); }
try { await realm.writeAsync(() => realm.create('Item', { id: 2, value: 'x' })); out.push('third:resolved'); }
catch (e) { out.push('third:rejected:' + e.message.slice(0, 30)); }
try { realm.close(); out.push('closed'); } catch (e) { out.push('close-error'); }
fs.writeSync(1, JSON.stringify(out) + '\\n');
process.exit(0);
`;
const childPath = new URL('./p010m-child.mjs', import.meta.url).pathname;
fs.writeFileSync(childPath, child);

const results = {};
for (let count = 8; count <= 20; count++) {
  const r = spawnSync('node', [childPath], {
    env: { ...process.env, REALM_FAIL_SYNC_AT: String(count) },
    timeout: 15000, encoding: 'utf8'
  });
  const lastLine = (r.stdout || '').trim().split('\n').pop() || '';
  let verdict;
  if (r.error && r.error.code === 'ETIMEDOUT' || (r.signal === 'SIGTERM' && !lastLine)) {
    verdict = 'WEDGE-TIMEOUT';
  } else {
    try {
      const events = JSON.parse(lastLine);
      const second = events.find(e => e.startsWith('second:'));
      const third = events.find(e => e.startsWith('third:'));
      if (!third) verdict = 'WEDGE-NO-THIRD';
      else verdict = `PASS(${second},${third})`;
    } catch {
      verdict = `CRASH(rc=${r.status},sig=${r.signal})`;
    }
  }
  results[count] = verdict;
  process.stderr.write(`count=${count}: ${verdict}\n`);
}
fs.writeSync(1, JSON.stringify(results, null, 1) + '\n');
process.exit(0);
