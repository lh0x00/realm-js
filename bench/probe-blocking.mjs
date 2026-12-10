// J-004: worst-case JS-thread blocking per operation class (large magnitudes survive noise)
import Realm from "realm";
import * as fs from "fs";

const schema = [
  { name: 'Message', properties: { id: 'int', conv: 'int', text: 'string', sentAt: 'date', sender: 'User?' }, primaryKey: 'id' },
  { name: 'User', properties: { id: 'int', name: 'string', email: 'string' }, primaryKey: 'id' },
];
fs.rmSync('/tmp/blk.realm', { force: true }); fs.rmSync('/tmp/blk.realm.lock', { force: true });
fs.rmSync('/tmp/blk.realm.management', { recursive: true, force: true });

// measure open cost (first open with schema creation)
let t0 = performance.now();
let realm = new Realm({ path: '/tmp/blk.realm', schema });
console.log(`first-open-with-schema-create: ${(performance.now() - t0).toFixed(1)}ms blocking`);

// seed 20k messages + 100 users
realm.write(() => {
  for (let u = 0; u < 100; u++) realm.create('User', { id: u, name: 'User ' + u, email: 'u' + u + '@x.com' });
  for (let i = 0; i < 20000; i++) {
    realm.create('Message', { id: i, conv: i % 10, text: 'message text content ' + 'x'.repeat(50 + (i % 100)), sentAt: new Date(1700000000000 + i * 1000), sender: realm.objectForPrimaryKey('User', i % 100) });
  }
});
realm.close();

// measure reopen cost
t0 = performance.now();
realm = new Realm({ path: '/tmp/blk.realm', schema });
console.log(`reopen-existing-20k-objects: ${(performance.now() - t0).toFixed(1)}ms blocking`);

// query evaluation (lazy — first materialization)
const msgs = realm.objects('Message');
t0 = performance.now();
const filtered = msgs.filtered('conv = 5');
const lazyCount = filtered.length; // forces evaluation
console.log(`query-eval-2k-of-20k-filter: ${(performance.now() - t0).toFixed(1)}ms blocking (${lazyCount} results)`);

// full materialization of results with field access
t0 = performance.now();
let acc = 0;
for (const m of filtered) { acc += m.text.length + m.id; }
console.log(`materialize-2k-objects-field-access: ${(performance.now() - t0).toFixed(1)}ms blocking`);

// object-graph traversal with link following
t0 = performance.now();
acc = 0;
const sample = msgs.filtered('conv = 1').slice(0, 500);
for (const m of sample) { acc += m.sender ? m.sender.name.length : 0; }
console.log(`link-traversal-500-objects: ${(performance.now() - t0).toFixed(1)}ms blocking`);

// sorted large result
t0 = performance.now();
const sorted = msgs.sorted('sentAt', true).slice(0, 100);
acc = sorted.length;
console.log(`sorted-20k-then-slice: ${(performance.now() - t0).toFixed(1)}ms blocking`);

// write transaction with moderate object count (the write callback itself — excludes durability)
t0 = performance.now();
realm.write(() => {
  for (let i = 0; i < 1000; i++) realm.create('Message', { id: 50000 + i, conv: 0, text: 'bulk', sentAt: new Date(), sender: null });
});
console.log(`write-1k-objects-total-commit: ${(performance.now() - t0).toFixed(1)}ms blocking`);

// big delete cascade-ish
t0 = performance.now();
realm.write(() => { realm.delete(msgs.filtered('conv = 0 AND id >= 50000')); });
console.log(`delete-1k-objects: ${(performance.now() - t0).toFixed(1)}ms blocking`);

realm.close();
process.exit(0);
