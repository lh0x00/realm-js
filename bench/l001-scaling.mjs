// L-001 scaling matrix: notification cost vs listener count x result-set size.
// Measures: commit-to-first-callback latency + total delivery time for N listeners.
import RealmPkg from "realm";
const Realm = RealmPkg.default ?? RealmPkg;
import fs from "node:fs";
const schema = [{ name: "Rec", properties: { id: "int", v: "int" }, primaryKey: "id" }];

async function probe(nListeners, resultSize) {
  const p = `/tmp/l001s-${nListeners}-${resultSize}.realm`;
  for (const s of ["", ".lock", ".management"]) try { fs.rmSync(p + s, { recursive: true }); } catch {}
  const r = new Realm({ path: p, schema });
  r.write(() => { for (let i = 0; i < resultSize * 2; i++) r.create("Rec", { id: i, v: i }); });
  // listeners on filtered results of varying sizes — shape-realistic
  let pending = 0, firstAt = 0, allAt = 0, writeAt = 0;
  for (let k = 0; k < nListeners; k++) {
    // distinct Results object per listener => independent notifier each
    const q = r.objects("Rec").filtered("v >= " + resultSize);
    q.addListener(() => {
      pending--;
      if (!firstAt) firstAt = performance.now();
      if (pending === 0) allAt = performance.now();
    });
  }
  await new Promise(res => setTimeout(res, 150)); // registration settle
  const latFirst = [], latAll = [];
  for (let round = 0; round < 15; round++) {
    firstAt = 0; allAt = 0; pending = nListeners;
    const done = new Promise(res => {
      const iv = setInterval(() => { if (allAt) { clearInterval(iv); res(); } }, 1);
      setTimeout(() => { clearInterval(iv); res(); }, 2000);
    });
    writeAt = performance.now();
    r.write(() => { const o = r.objectForPrimaryKey("Rec", resultSize); o.v += 0 === round % 2 ? 1 : -1; });
    await done;
    if (firstAt) latFirst.push(firstAt - writeAt);
    if (allAt) latAll.push(allAt - writeAt);
  }
  r.close();
  const med = arr => arr.length ? +arr.sort((a, b) => a - b)[Math.floor(arr.length / 2)].toFixed(2) : null;
  return { firstMs: med(latFirst), allMs: med(latAll), rounds: latAll.length };
}
const out = {};
for (const [nl, rs] of [[1, 1000], [10, 1000], [30, 1000], [10, 100]]) {
  out[`L${nl}_R${rs}`] = await probe(nl, rs);
}
fs.writeSync(1, JSON.stringify(out, null, 1) + "\n");
process.exit(0);
