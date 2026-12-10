// bisect v2: variant files INSIDE workspace so module resolution works
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const here = path.dirname(new URL(import.meta.url).pathname);
function makeVariant(name, body) {
  const file = path.join(here, "_vb_" + name + ".mjs");
  fs.writeFileSync(file, `import Realm from "realm";
const dbPath = process.argv[2];
const realm = new Realm({ path: dbPath, schema: [{ name: "Rec", primaryKey: "id", properties: { id: "int", payload: "string", crc: "int" } }] });
${body}
realm.close();
`);
  return file;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bisect2-"));
const dbPath = path.join(dir, "crash.realm");
const Realm = (await import("realm")).default;
const r = new Realm({ path: dbPath, schema: [{ name: "Rec", primaryKey: "id", properties: { id: "int", payload: "string", crc: "int" } }] });
r.write(() => r.create("Rec", { id: 0, payload: "x", crc: 0 }));
r.close();

const variants = {
  "openclose": "",
  "scan": 'const objs = realm.objects("Rec"); let n = 0; for (const o of objs) n++; console.log("n", n);',
};
for (const [name, body] of Object.entries(variants)) {
  const file = makeVariant(name, body);
  const t0 = Date.now();
  const v = spawn("node", [file, dbPath], { stdio: ["ignore", "pipe", "pipe"] });
  let err = "";
  v.stderr.on("data", (d) => (err += d));
  const exitP = new Promise((r2) => v.on("exit", r2));
  const timeoutP = new Promise((r2) => setTimeout(() => r2("TIMEOUT"), 3500));
  const res = await Promise.race([exitP.then(() => "EXIT"), timeoutP]);
  if (res === "TIMEOUT") v.kill("SIGKILL");
  console.log(`${name}: ${res} in ${Date.now() - t0}ms${err ? " err:" + err.slice(0, 80) : ""}`);
  fs.rmSync(file, { force: true });
}
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);
