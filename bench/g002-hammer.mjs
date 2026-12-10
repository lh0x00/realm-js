import { spawn } from "node:child_process";
import * as fs from "node:fs";
for (const s of ['', '.lock', '.management']) fs.rmSync('/tmp/g002hammer.realm' + s, { force: true, recursive: true });
const workerPath = new URL('./g002-hammer-worker.mjs', import.meta.url).pathname;
function runWorker(role) {
  return new Promise((resolve) => {
    const p = spawn('node', [workerPath], { env: { ...process.env, WORKER_ROLE: role } });
    let stdout = '', stderr = '';
    p.stdout.on('data', d => stdout += d);
    p.stderr.on('data', d => stderr += d);
    p.on('close', (code) => resolve({ role, code, out: stdout.trim(), err: stderr.slice(0, 150) }));
    setTimeout(() => { try { p.kill('SIGKILL'); } catch {} resolve({ role, code: 'TIMEOUT', out: stdout, err: 'killed' }); }, 45000);
  });
}
const results = await Promise.all([runWorker('A'), runWorker('B'), runWorker('C')]);
const pass = results.every(r => {
  try { const o = JSON.parse(r.out.split('\n').pop()); return o.errors.length === 0 && r.code === 0; } catch { return false; }
});
console.log('HAMMER:', pass ? 'PASS' : 'FAIL', '-', results.map(r => `${r.role}:${r.code}:${r.out.slice(0, 60)}`).join(' | '));
process.exit(pass ? 0 : 1);
