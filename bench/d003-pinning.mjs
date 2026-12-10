// D-003 decisive probe (architecture-corrected): a second idle Realm instance pins
// the version at its open/last-refresh. Does writer churn then grow the file
// unboundedly (versions not reclaimable) vs control without idle instance?
import Realm from "realm";
import fs from "node:fs";
function trial(withIdleInstance) {
  const p = `/tmp/d003-${withIdleInstance ? "pinned" : "ctrl"}.realm`;
  for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
  const schema = [{ name: "Item", properties: { id: "int", payload: "string" } }];
  const w = new Realm({ path: p, schema });
  let id = 0;
  w.write(() => { for (let i = 0; i < 500; i++) w.create("Item", { id: id++, payload: "x".repeat(300) }); });
  let idle = null;
  if (withIdleInstance) {
    idle = new Realm({ path: p, schema }); // pins version at open; never refreshed again
    idle.objects("Item").length; // force read-transaction materialization
  }
  const traj = [];
  for (let cycle = 0; cycle < 40; cycle++) {
    w.write(() => { for (let i = 0; i < 100; i++) { w.create("Item", { id: id, payload: "x".repeat(300 + (id % 5) * 100) }); id++; } });
    w.write(() => {
      const all = w.objects("Item").sorted("id");
      const n = Math.min(100, all.length - 200);
      if (n > 0) { const snap = all.snapshot().slice(0, n); for (const o of snap) w.delete(o); }
    });
    if (cycle % 10 === 0 || cycle === 39) traj.push({ cycle, fileKB: Math.round(fs.statSync(p).size / 1024) });
  }
  const out = { withIdleInstance, traj, finalKB: Math.round(fs.statSync(p).size / 1024) };
  w.close();
  if (idle) idle.close();
  return out;
}
const ctrl = trial(false);
const pin = trial(true);
console.log(JSON.stringify({ ctrl, pin }));
process.exit(0);
