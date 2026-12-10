// Probe: does writeAsync batching actually amortize disk syncs?
// If total time scales with commit count linearly at ~per-commit-sync cost, batching is broken.
import Realm from "realm";
import * as fs from "fs";

const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
fs.rmSync('/tmp/pb.realm', { force: true }); fs.rmSync('/tmp/pb.realm.lock', { force: true });
fs.rmSync('/tmp/pb.realm.management', { recursive: true, force: true });
const realm = new Realm({ path: '/tmp/pb.realm', schema });

for (const n of [20, 100, 400]) {
  const base = n * 10000;
  // ensure queue is deep BEFORE first write block runs: issue all synchronously
  const t0 = performance.now();
  const promises = [];
  for (let i = 0; i < n; i++) {
    promises.push(realm.writeAsync(() => realm.create('Item', { id: base + i, value: 'x' })));
  }
  await Promise.all(promises);
  const total = performance.now() - t0;
  console.log(`n=${n}: total=${total.toFixed(1)}ms per-commit=${(total / n * 1000).toFixed(1)}us`);
}
// comparison: batched sync write (single transaction, n objects) — lower bound reference
{
  const t0 = performance.now();
  realm.write(() => { for (let i = 0; i < 400; i++) realm.create('Item', { id: 900000 + i, value: 'x' }); });
  console.log(`single-sync-write 400 objects: ${(performance.now() - t0).toFixed(1)}ms`);
}
realm.close();
process.exit(0);
