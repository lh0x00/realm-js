// writeAsync strict-durability writer: prints RESOLVED-<id> only after promise resolves.
// Contract: any id whose RESOLVED line printed before kill MUST be present in file.
import Realm from "realm";
const path = process.argv[2];
const enc = process.argv[3] === 'true';
const schema = [{ name: 'Item', properties: { id: 'int', value: 'string' }, primaryKey: 'id' }];
const key = enc ? { encryptionKey: new Uint8Array(64).fill(7) } : {};
const realm = new Realm({ path, schema, ...key });
let i = 0;
async function pump() {
  while (true) {
    const id = i++;
    await realm.writeAsync(() => realm.create('Item', { id, value: 'w' }));
    console.log(`RESOLVED-${id}`);
    // small yield so stdout flushes and killer can hit mid-stream
    await new Promise(r => setTimeout(r, 1));
  }
}
pump().catch(e => { console.error('pump error', e); process.exit(1); });
