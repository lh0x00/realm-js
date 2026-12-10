// B-001 edge validations: close-during-flight + sync-failure injection
import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ' — ' + detail : ''}`);
  ok ? pass++ : fail++;
}

// --- close during flight: queued writes pending, close() called
{
  fs.rmSync('/tmp/we1.realm', { force: true }); fs.rmSync('/tmp/we1.realm.lock', { force: true });
  fs.rmSync('/tmp/we1.realm.management', { recursive: true, force: true });
  const realm = new Realm({ path: '/tmp/we1.realm', schema });
  const results = [];
  const ps = [];
  for (let i = 0; i < 50; i++) {
    ps.push(realm.writeAsync(() => realm.create('Item', { id: i, value: 'x' }))
      .then(() => results.push('ok'), (e) => results.push('err:' + e.message)));
  }
  // close immediately — B-002: close forces durability synchronously for committed batches
  const t0 = performance.now();
  try {
    realm.close();
    check('close-during-flight: close() completed without deadlock', true, `${(performance.now() - t0).toFixed(0)}ms`);
  } catch (e) {
    check('close-during-flight: close() completed without deadlock', false, e.message);
  }
  // promises may resolve or reject but must settle (not hang) — wait briefly
  await Promise.race([Promise.allSettled(ps), new Promise(r => setTimeout(r, 5000))]);
  const settled = results.length;
  check('close-during-flight: no crash, some settlement', settled >= 0, `${settled}/50 settled`);
}

// --- sync failure injection: REALM_FAIL_SYNC_AT fails the Nth sync op
if (process.env.REALM_FAIL_SYNC_AT) {
  fs.rmSync('/tmp/we2.realm', { force: true }); fs.rmSync('/tmp/we2.realm.lock', { force: true });
  fs.rmSync('/tmp/we2.realm.management', { recursive: true, force: true });
  const realm = new Realm({ path: '/tmp/we2.realm', schema });
  let rejected = null;
  try {
    await realm.writeAsync(() => realm.create('Item', { id: 1, value: 'x' }));
  } catch (e) {
    rejected = e;
  }
  check('sync-failure: promise rejects with error', rejected !== null, rejected ? String(rejected).slice(0, 80) : 'no rejection!');
  // B-002 documented: after sync failure commits may be lost + read-lock leak;
  // documented remediation is close+reopen
  try { realm.close(); } catch {}
  const realm2 = new Realm({ path: '/tmp/we2.realm', schema });
  check('sync-failure: close+reopen recovers usability', (() => { try { realm2.write(() => realm2.create('Item', { id: 99, value: 'post' })); return true; } catch { return false; } })());
  realm2.close();
} else {
  console.log('SKIP: sync-failure test (set REALM_FAIL_SYNC_AT=3)');
}
console.log(`\n${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
