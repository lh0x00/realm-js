// D-002 decisive probe: file-size trajectory over extended churn cycles.
// Plateau => freelist reclamation functional; linear growth => fragmentation defect.
import Realm from "realm";
import fs from "node:fs";
const p = "/tmp/d002-probe.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const schema = [{ name: "Item", properties: { id: "int", payload: "string", ts: "int" } }];
const r = new Realm({ path: p, schema });
const traj = [];
let id = 0;
// each cycle: insert 500, delete oldest 500 — steady-state live count ~500
for (let cycle = 0; cycle < 60; cycle++) {
  r.write(() => {
    for (let i = 0; i < 500; i++) r.create("Item", { id: id++, payload: "x".repeat(100), ts: id });
  });
  r.write(() => {
    const all = r.objects("Item").sorted("id");
    const n = Math.min(500, all.length);
    for (let i = n - 1; i >= 0; i--) r.delete(all[i]);
  });
  if (cycle % 10 === 0 || cycle === 59) {
    const sz = fs.statSync(p).size;
    const live = r.objects("Item").length;
    traj.push({ cycle, fileKB: Math.round(sz / 1024), live });
  }
}
console.log(JSON.stringify({ traj, liveFinal: r.objects("Item").length }));
r.close();
process.exit(0);
