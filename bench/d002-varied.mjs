// D-002 varied-size fragmentation probe: object sizes vary 50-2000 bytes — freelist
// size-matching stress. Growth plateau vs linear is the verdict signal.
import Realm from "realm";
import fs from "node:fs";
const p = "/tmp/d002v-probe.realm";
for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
const schema = [{ name: "Item", properties: { id: "int", payload: "string", bucket: "int" } }];
const r = new Realm({ path: p, schema });
const traj = [];
let id = 0;
// rolling window of ~2000 live objects with varied sizes; delete oldest 200, insert 200/cycle
for (let cycle = 0; cycle < 80; cycle++) {
  r.write(() => {
    for (let i = 0; i < 200; i++) {
      const sz = 50 + (id % 40) * 50; // 50..2000 bytes varied deterministically
      r.create("Item", { id: id, payload: "x".repeat(sz), bucket: id++ % 7 });
    }
  });
  r.write(() => {
    const all = r.objects("Item").sorted("id");
    if (all.length > 2000) {
      const n = all.length - 2000;
      const slice = all.snapshot().slice(0, n);
      for (const o of slice) r.delete(o);
    }
  });
  if (cycle % 20 === 0 || cycle === 79) {
    traj.push({ cycle, fileKB: Math.round(fs.statSync(p).size / 1024), live: r.objects("Item").length });
  }
}
console.log(JSON.stringify({ traj }));
r.close();
process.exit(0);
