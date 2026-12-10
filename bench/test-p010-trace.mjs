// P-010 count=10 trace: what exactly happens when final helper-thread sync fails?
import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
fs.rmSync('/tmp/p010.realm', { force: true }); fs.rmSync('/tmp/p010.realm.lock', { force: true });
fs.rmSync('/tmp/p010.realm.management', { recursive: true, force: true });

process.on('uncaughtException', (e) => {
  console.error('[TRACE] uncaughtException:', e.message.slice(0, 100));
  // don't exit — observe what else happens
});
process.on('unhandledRejection', (e) => {
  console.error('[TRACE] unhandledRejection:', String(e).slice(0, 100));
});

const realm = new Realm({ path: '/tmp/p010.realm', schema });
// warm commit — consumes initial sync counts (protected: injection may hit HERE)
try {
  await realm.writeAsync(() => realm.create('Item', { id: 0, value: 'x' }));
  console.error('[TRACE] warm commit resolved');
} catch (e) {
  console.error('[TRACE] warm commit REJECTED (injection hit warm):', e.message.slice(0, 60));
}
// failing commit
let rejected = null;
try {
  await realm.writeAsync(() => realm.create('Item', { id: 1, value: 'x' }));
  console.error('[TRACE] second commit RESOLVED (injection missed?)');
} catch (e) {
  rejected = e;
  console.error('[TRACE] second commit REJECTED:', e.message.slice(0, 80));
}
// what happens on subsequent write?
try {
  await realm.writeAsync(() => realm.create('Item', { id: 2, value: 'x' }));
  console.error('[TRACE] third commit resolved');
} catch (e) {
  console.error('[TRACE] third commit rejected:', e.message.slice(0, 80));
}
try { realm.close(); console.error('[TRACE] closed'); } catch (e) { console.error('[TRACE] close error:', e.message.slice(0, 60)); }
setTimeout(() => { console.error('[TRACE] end of test, exiting'); process.exit(0); }, 500);
