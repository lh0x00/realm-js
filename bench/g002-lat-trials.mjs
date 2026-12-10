import Realm from "realm";
import * as fs from "node:fs";
const key = new Uint8Array(64).fill(3);
function trial(rows, payload, commits) {
  for (const s of ['', '.lock', '.management']) fs.rmSync('/tmp/enclat.realm' + s, { force: true, recursive: true });
  const schema = [{ name: 'T', properties: { id: 'int', v: 'string' }, primaryKey: 'id' }];
  const r = new Realm({ path: '/tmp/enclat.realm', schema, encryptionKey: key });
  r.write(() => { for (let i = 0; i < rows; i++) r.create('T', { id: i, v: 'x'.repeat(payload) }); });
  for (let i = 0; i < 30; i++) r.write(() => { r.objectForPrimaryKey('T', i % rows).v = 'y'.repeat(payload); });
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < commits; i++) r.write(() => { r.objectForPrimaryKey('T', i % rows).v = 'z'.repeat(payload); });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / commits;
  r.close();
  return ms;
}
const out = { small: [], wide: [] };
for (let t = 0; t < 5; t++) out.small.push(+trial(100, 60, 60).toFixed(3));
// wide-commit shape: each commit touches 10 distinct objects = more pages/IV blocks
function trialWide() {
  for (const s of ['', '.lock', '.management']) fs.rmSync('/tmp/enclat.realm' + s, { force: true, recursive: true });
  const schema = [{ name: 'T', properties: { id: 'int', v: 'string' }, primaryKey: 'id' }];
  const r = new Realm({ path: '/tmp/enclat.realm', schema, encryptionKey: key });
  r.write(() => { for (let i = 0; i < 2000; i++) r.create('T', { id: i, v: 'x'.repeat(200) }); });
  for (let i = 0; i < 10; i++) r.write(() => { for (let k = 0; k < 10; k++) r.objectForPrimaryKey('T', (i*10+k) % 2000).v = 'y'.repeat(200); });
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 40; i++) r.write(() => { for (let k = 0; k < 10; k++) r.objectForPrimaryKey('T', (i*10+k) % 2000).v = 'z'.repeat(200); });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 40;
  r.close();
  return ms;
}
for (let t = 0; t < 5; t++) out.wide.push(+trialWide().toFixed(3));
console.log(JSON.stringify(out));
