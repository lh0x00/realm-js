import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
const here = path.dirname(fileURLToPath(import.meta.url));
if (process.env.CHILD) {
  const [mod] = process.argv.slice(2);
  const Realm = (await import(mod)).default;
  const fs = await import("node:fs");
  const p = `/tmp/ntf-${process.pid}.realm`;
  for (const s of ["", ".lock", ".management"]) { try { fs.rmSync(p + s, { force: true, recursive: true }); } catch {} }
  const schema = [{ name: "T", properties: { id: "int", v: "string" }, primaryKey: "id" }];
  const r = new Realm({ path: p, schema });
  r.write(() => { for (let i = 0; i < 100; i++) r.create("T", { id: i, v: "x" }); });
  const items = r.objects("T");
  const notifTs = [];
  items.addListener(() => { notifTs.push(process.hrtime.bigint()); });
  await new Promise((res) => setTimeout(res, 150)); // registration callback fires here
  const base = notifTs.length; // how many fired before writes (should be 1)
  const writeTs = [];
  for (let round = 0; round < 5; round++) {
    writeTs.push(process.hrtime.bigint());
    r.write(() => { r.objectForPrimaryKey("T", round).v = "t" + round; });
    await new Promise((res) => setTimeout(res, 120)); // let notification deliver
  }
  const lat = [];
  for (let i = 0; i < 5; i++) {
    const nt = notifTs[base + i];
    if (nt) lat.push(Number(nt - writeTs[i]) / 1e6);
  }
  console.log("NTF|" + JSON.stringify(lat.map((x) => +x.toFixed(2))));
  r.close();
  process.exit(0);
}
const FORK = path.resolve(here, "../../packages/realm/dist/platform/node/index.js");
const VANILLA = path.join(here, "node_modules/realm/dist/platform/node/index.js");
for (const [label, mod] of [["vanilla", VANILLA], ["fork", FORK]]) {
  const r = spawnSync("node", [fileURLToPath(import.meta.url), mod], { env: { ...process.env, CHILD: "1" }, encoding: "utf8", timeout: 60000 });
  const m = (r.stdout || "").match(/NTF\|(.*)/);
  console.log(label + ": " + (m ? m[1] : "FAIL " + (r.stderr || "").slice(0, 100)));
}
