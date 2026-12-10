import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
// pre-grow to steady state
fs.rmSync('/tmp/pr.realm', { force: true }); fs.rmSync('/tmp/pr.realm.lock', { force: true });
fs.rmSync('/tmp/pr.realm.management', { recursive: true, force: true });
const realm = new Realm({ path: '/tmp/pr.realm', schema });
realm.write(() => { for (let i = 0; i < 2000; i++) realm.create('Item', { id: i, value: 'x'.repeat(60) }); });
// sync writes, 100 individual commits
const t0 = performance.now();
for (let i = 2000; i < 2100; i++) realm.write(() => realm.create('Item', { id: i, value: 'y'.repeat(60) }));
const syncMs = performance.now() - t0;
console.log(`sync write x100: total=${syncMs.toFixed(1)}ms per-commit=${(syncMs * 10).toFixed(0)}us`);
// writeAsync burst x100
const ta = performance.now();
await Promise.all(Array.from({ length: 100 }, (_, i) =>
  realm.writeAsync(() => realm.create('Item', { id: 3000 + i, value: 'z'.repeat(60) }))));
const asyncMs = performance.now() - ta;
console.log(`writeAsync burst x100: total=${asyncMs.toFixed(1)}ms per-commit=${(asyncMs * 10).toFixed(0)}us speedup=${(syncMs / asyncMs).toFixed(2)}x`);
realm.close();
process.exit(0);
