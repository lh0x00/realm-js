// Isolated sync-failure test: calibrate injection to hit writeAsync commit, not open
import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
fs.rmSync('/tmp/wsf.realm', { force: true }); fs.rmSync('/tmp/wsf.realm.lock', { force: true });
fs.rmSync('/tmp/wsf.realm.management', { recursive: true, force: true });
const realm = new Realm({ path: '/tmp/wsf.realm', schema });
// warm up with one normal writeAsync so we know injection hits the SECOND one
await realm.writeAsync(() => realm.create('Item', { id: 0, value: 'warm' }));
console.log('warm commit ok');
let rejected = null;
try {
  await realm.writeAsync(() => realm.create('Item', { id: 1, value: 'victim' }));
  console.log('second commit RESOLVED (injection did not fire?)');
} catch (e) {
  rejected = e;
  console.log('second commit REJECTED:', String(e).slice(0, 100));
}
try { realm.close(); console.log('close ok'); } catch (e) { console.log('close err:', String(e).slice(0, 60)); }
// recovery: close+reopen
try {
  const realm2 = new Realm({ path: '/tmp/wsf.realm', schema });
  realm2.write(() => realm2.create('Item', { id: 99, value: 'post' }));
  console.log('reopen+write ok, count =', realm2.objects('Item').length);
  realm2.close();
} catch (e) {
  console.log('reopen FAILED:', String(e).slice(0, 100));
}
process.exit(0);
