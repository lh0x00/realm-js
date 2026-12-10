// Does tiny-commit latency degrade as the freelist fragments?
// Shape: churn a file to build freelist entries, then measure tiny commits.
import Realm from "realm";
import * as fs from "node:fs";

const schema = [{ name: 'T', properties: { id: 'int', v: 'string' }, primaryKey: 'id' }];
function buildFile(path, churnRounds) {
  for (const s of ['', '.lock', '.management']) fs.rmSync(path + s, { force: true, recursive: true });
  const r = new Realm({ path, schema });
  r.write(() => { for (let i = 0; i < 5000; i++) r.create('T', { id: i, v: 'x'.repeat(100) }); });
  // churn: delete+recreate varying-size objects to fragment free space
  for (let round = 0; round < churnRounds; round++) {
    r.write(() => {
      for (let k = 0; k < 50; k++) {
        const id = (round * 50 + k) % 5000;
        const o = r.objectForPrimaryKey('T', id);
        if (o) r.delete(o);
        r.create('T', { id, v: 'x'.repeat(100 + (round % 7) * 40) });
      }
    });
  }
  r.close();
}
function measure(path, label) {
  const r = new Realm({ path, schema });
  // warm
  for (let i = 0; i < 20; i++) r.write(() => { r.objectForPrimaryKey('T', i % 100).v = 'w'.repeat(100); });
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 100; i++) r.write(() => { r.objectForPrimaryKey('T', i % 100).v = 'z'.repeat(100); });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 100;
  r.close();
  console.log(label, ms.toFixed(3), 'ms/commit');
  return ms;
}
buildFile('/tmp/fl-pristine.realm', 0);
buildFile('/tmp/fl-churned.realm', 300);
for (let t = 0; t < 3; t++) {
  measure('/tmp/fl-pristine.realm', 'pristine   ');
  measure('/tmp/fl-churned.realm', 'churned-300');
}
