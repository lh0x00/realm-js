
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
fs.writeSync(1, JSON.stringify(out) + '\n');
process.exit(0);
