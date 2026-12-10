// Critical pattern: serial writeAsync chains (writeAsync in .then of another)
// + strict-durability promise semantics
import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
fs.rmSync('/tmp/ws.realm', { force: true }); fs.rmSync('/tmp/ws.realm.lock', { force: true });
fs.rmSync('/tmp/ws.realm.management', { recursive: true, force: true });
const realm = new Realm({ path: '/tmp/ws.realm', schema });

// serial chain — the pattern that hit the reentrancy guard
let chainOk = true;
try {
  for (let i = 0; i < 10; i++) {
    await realm.writeAsync(() => realm.create('Item', { id: i, value: 'chain' }));
  }
} catch (e) {
  chainOk = false;
  console.log('CHAIN FAIL:', e.message);
}
console.log(`serial-chain(10): ${chainOk ? 'PASS' : 'FAIL'} count=${realm.objects('Item').length}`);

// parallel-resolve-ordering: resolutions must be in commit order
const order = [];
const ps = [];
for (let i = 0; i < 30; i++) {
  ps.push(realm.writeAsync(() => realm.create('Item', { id: 100 + i, value: 'o' })).then(() => order.push(i)));
}
await Promise.all(ps);
const inOrder = order.every((v, idx) => v === idx);
console.log(`completion-ordering: ${inOrder ? 'PASS' : 'FAIL'} [${order.slice(0, 8).join(',')}...]`);
realm.close();
process.exit(chainOk && inOrder ? 0 : 1);
