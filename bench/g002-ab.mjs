// G-002 rigorous A/B: same binary, interleaved trials.
// child mode does one trial; parent spawns interleaved A(optimized)/B(invalidate-always).
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";

if (process.env.CHILD) {
  const Realm = (await import("realm")).default;
  const key = new Uint8Array(64).fill(3);
  const wide = process.env.SHAPE === 'wide';
  const rows = wide ? 2000 : 100, payload = wide ? 200 : 60;
  const per = wide ? 10 : 1, commits = wide ? 40 : 60;
  for (const s of ['', '.lock', '.management']) fs.rmSync('/tmp/g002ab.realm' + s, { force: true, recursive: true });
  const schema = [{ name: 'T', properties: { id: 'int', v: 'string' }, primaryKey: 'id' }];
  const r = new Realm({ path: '/tmp/g002ab.realm', schema, encryptionKey: key });
  r.write(() => { for (let i = 0; i < rows; i++) r.create('T', { id: i, v: 'x'.repeat(payload) }); });
  for (let i = 0; i < 20; i++) r.write(() => { for (let k = 0; k < per; k++) r.objectForPrimaryKey('T', (i*per+k) % rows).v = 'y'.repeat(payload); });
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < commits; i++) r.write(() => { for (let k = 0; k < per; k++) r.objectForPrimaryKey('T', (i*per+k) % rows).v = 'z'.repeat(payload); });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / commits;
  r.close();
  process.stdout.write(JSON.stringify({ ms: +ms.toFixed(3) }));
  process.exit(0);
}

const self = new URL(import.meta.url).pathname;
function trial(shape, invalidateAlways) {
  const env = { ...process.env, CHILD: '1', SHAPE: shape };
  if (invalidateAlways) env.REALM_IV_CACHE_INVALIDATE_ALWAYS = '1';
  if (process.env.REALM_SYNC_STATS) env.REALM_SYNC_STATS = '1';
  const r = spawnSync('node', [self], { env, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) return null;
  return JSON.parse(r.stdout.trim()).ms;
}
const out = {};
for (const shape of ['small', 'wide']) {
  const opt = [], base = [];
  for (let t = 0; t < 7; t++) {
    const a = trial(shape, false), b = trial(shape, true); // interleave to cancel drift
    if (a != null) opt.push(a);
    if (b != null) base.push(b);
  }
  opt.sort((x, y) => x - y); base.sort((x, y) => x - y);
  out[shape] = { optimized_median: opt[Math.floor(opt.length/2)], baseline_median: base[Math.floor(base.length/2)], opt_all: opt, base_all: base };
}
console.log(JSON.stringify(out, null, 1));
