// B-001 validation: writeAsync correctness + batching + strict durability
import Realm from "realm";
import fs from 'fs';

const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];

function cleanOpen(path, enc) {
  fs.rmSync(path, { recursive: true, force: true });
  fs.rmSync(path + '.lock', { force: true });
  fs.rmSync(path + '.management', { recursive: true, force: true });
  const key = enc ? { encryptionKey: new Uint8Array(64).fill(7) } : {};
  return new Realm({ path, schema, ...key });
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ' — ' + detail : ''}`);
}

// --- Test 1: basic writeAsync resolves with result and data is readable
{
  const realm = cleanOpen('/tmp/wa1.realm', false);
  const ret = await realm.writeAsync(() => {
    realm.create('Item', { id: 1, value: 'hello' });
    return 42;
  });
  check('basic: resolves with callback return value', ret === 42, `got ${ret}`);
  const obj = realm.objectForPrimaryKey('Item', 1);
  check('basic: committed data readable', obj?.value === 'hello');
  realm.close();
}

// --- Test 2: callback throw => reject + nothing committed
{
  const realm = cleanOpen('/tmp/wa2.realm', false);
  let rejected = null;
  try {
    await realm.writeAsync(() => {
      realm.create('Item', { id: 1, value: 'partial' });
      throw new Error('boom');
    });
  } catch (e) {
    rejected = e;
  }
  check('throw: promise rejects with callback error', rejected?.message === 'boom', String(rejected));
  check('throw: nothing committed', realm.objects('Item').length === 0, `count=${realm.objects('Item').length}`);
  check('throw: realm still usable', (() => { realm.write(() => realm.create('Item', { id: 5, value: 'x' })); return realm.objects('Item').length === 1; })());
  realm.close();
}

// --- Test 3: batching throughput — 200 tiny writeAsync vs 200 sync writes
{
  const realm = cleanOpen('/tmp/wa3.realm', false);
  // warm
  for (let i = 0; i < 10; i++) realm.write(() => realm.create('Item', { id: 10000 + i, value: 'w' }));

  let t0 = performance.now();
  for (let i = 0; i < 200; i++) realm.write(() => realm.create('Item', { id: i, value: 'sync' }));
  const syncMs = performance.now() - t0;

  t0 = performance.now();
  const promises = [];
  for (let i = 0; i < 200; i++) {
    promises.push(realm.writeAsync(() => realm.create('Item', { id: 1000 + i, value: 'async' })));
  }
  const issueMs = performance.now() - t0;
  await Promise.all(promises);
  const totalAsyncMs = performance.now() - t0;

  check('batching: all 200 committed', realm.objects('Item').length === 410, `count=${realm.objects('Item').length}`);
  console.log(`  [perf] sync 200 writes: ${syncMs.toFixed(1)}ms | writeAsync issue: ${issueMs.toFixed(1)}ms | total incl durability: ${totalAsyncMs.toFixed(1)}ms | speedup(issue): ${(syncMs / issueMs).toFixed(1)}x | speedup(total): ${(syncMs / totalAsyncMs).toFixed(1)}x`);
  check('batching: issue-path faster than sync', issueMs < syncMs / 2, `${(syncMs / issueMs).toFixed(1)}x`);
  realm.close();
}

// --- Test 4: interleave sync write with async queue
{
  const realm = cleanOpen('/tmp/wa4.realm', false);
  const p1 = realm.writeAsync(() => realm.create('Item', { id: 1, value: 'a1' }));
  realm.write(() => realm.create('Item', { id: 2, value: 'sync' }));
  const p2 = realm.writeAsync(() => realm.create('Item', { id: 3, value: 'a2' }));
  await Promise.all([p1, p2]);
  check('interleave: all writes present', realm.objects('Item').length === 3, `count=${realm.objects('Item').length}`);
  realm.close();
}

// --- Test 5: strict durability — write, await, reopen in NEW process verification is separate;
// here verify resolved writes readable after close+reopen (in-process crash proxy)
{
  const realm = cleanOpen('/tmp/wa5.realm', false);
  await realm.writeAsync(() => realm.create('Item', { id: 1, value: 'durable' }));
  realm.close();
  const keyless = { path: '/tmp/wa5.realm', schema };
  const realm2 = new Realm(keyless);
  check('durability: data present after close+reopen', realm2.objectForPrimaryKey('Item', 1)?.value === 'durable');
  realm2.close();
}

// --- Test 6: reentrancy — writeAsync issued inside write() defers execution
// (never nested inline); it must either resolve correctly after the outer write
// or reject with a transaction-state error — crash or corruption is the failure mode.
{
  const realm = cleanOpen('/tmp/wa6.realm', false);
  let outcome = 'none';
  realm.write(() => {
    realm.create('Item', { id: 7, value: 'outer' });
    const p = realm.writeAsync(() => realm.create('Item', { id: 1, value: 'nested' }));
    p.then(() => outcome = 'resolved', (e) => outcome = 'rejected:' + e.message);
  });
  await new Promise(r => setTimeout(r, 500));
  const ids = realm.objects('Item').map(o => o.id).sort();
  const consistent = outcome === 'resolved' ? (ids.length === 2 && ids.includes(1) && ids.includes(7)) : ids.length === 1;
  check('reentrancy: deferred execution consistent', consistent, `${outcome} ids=[${ids}]`);
  realm.close();
}

// --- Test 7: encrypted writeAsync (production config)
{
  const realm = cleanOpen('/tmp/wa7.realm', true);
  await realm.writeAsync(() => realm.create('Item', { id: 1, value: 'encrypted' }));
  realm.close();
  const realm2 = new Realm({ path: '/tmp/wa7.realm', schema, encryptionKey: new Uint8Array(64).fill(7) });
  check('encrypted: writeAsync durable', realm2.objectForPrimaryKey('Item', 1)?.value === 'encrypted');
  realm2.close();
}

const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
