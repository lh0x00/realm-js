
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
fs.writeSync(1, JSON.stringify({ consistent, count: ids.length, problems: problems.slice(0, 3) }) + '\n');
process.exit(0);
