// D-001: structural write amplification measurement (byte-counting, timing-noise-immune)
// WAF = bytes written to file / logical bytes of user data written
import Realm from "realm";
import * as fs from "fs";
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];

function freshFile(p) {
  fs.rmSync(p, { force: true }); fs.rmSync(p + '.lock', { force: true });
  fs.rmSync(p + '.management', { recursive: true, force: true });
}
function fsize(p) { return fs.statSync(p).size; }

// --- W1-like: tiny commits, one small object each
{
  const p = '/tmp/waf1.realm';
  freshFile(p);
  const realm = new Realm({ path: p, schema });
  realm.write(() => realm.create('Item', { id: 0, value: 'x'.repeat(50) }));
  const base = fsize(p);
  const N = 200, payloadBytes = 60; // ~60 bytes logical per object
  for (let i = 1; i <= N; i++) {
    realm.write(() => realm.create('Item', { id: i, value: 'x'.repeat(50) }));
  }
  const grown = fsize(p) - base;
  const logical = N * payloadBytes;
  console.log(`W1-tiny-insert-commits: file grew ${grown}B for ${logical}B logical -> WAF ${(grown / logical).toFixed(1)}x over ${N} commits (${(grown / N).toFixed(0)}B/commit)`);
  realm.close();
}

// --- update-in-place pattern: same object updated repeatedly
{
  const p = '/tmp/waf2.realm';
  freshFile(p);
  const realm = new Realm({ path: p, schema });
  realm.write(() => realm.create('Item', { id: 0, value: 'x'.repeat(50) }));
  const base = fsize(p);
  const N = 200, logicalBytesWritten = 60;
  for (let i = 0; i < N; i++) {
    realm.write(() => { realm.objectForPrimaryKey('Item', 0).value = 'y'.repeat(50); });
  }
  const grown = fsize(p) - base;
  const logical = N * logicalBytesWritten;
  console.log(`update-in-place: file grew ${grown}B for ${logical}B logical -> WAF ${(grown / logical).toFixed(1)}x over ${N} commits (${(grown / N).toFixed(0)}B/commit)`);
  realm.close();
}

// --- large batch: 1000 objects in ONE commit (comparison reference)
{
  const p = '/tmp/waf3.realm';
  freshFile(p);
  const realm = new Realm({ path: p, schema });
  realm.write(() => realm.create('Item', { id: 0, value: 'x'.repeat(50) }));
  const base = fsize(p);
  const N = 1000, payloadBytes = 60;
  realm.write(() => { for (let i = 1; i <= N; i++) realm.create('Item', { id: i, value: 'x'.repeat(50) }); });
  const grown = fsize(p) - base;
  const logical = N * payloadBytes;
  console.log(`batch-1000-one-commit: file grew ${grown}B for ${logical}B logical -> WAF ${(grown / logical).toFixed(1)}x (${(grown / N).toFixed(0)}B/object)`);
  realm.close();
}
process.exit(0);
