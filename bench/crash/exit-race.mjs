// measure verify-child exit-time distribution — is the hang a race?
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const VERIFIER = "/Users/hieu.lv/Workspaces/lh0x00-workspaces/realm-js/bench/crash/verify-child.mjs";
// prepare one clean db
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exitrace-"));
const dbPath = path.join(dir, "crash.realm");
const Realm = (await import("realm")).default;
const r = new Realm({ path: dbPath, schema: [{ name: "Rec", primaryKey: "id", properties: { id: "int", payload: "string", crc: "int" } }] });
r.write(() => r.create("Rec", { id: 0, payload: "x", crc: 0 }));
r.close();

for (let i = 0; i < 8; i++) {
  const t0 = Date.now();
  const v = spawn("node", [VERIFIER, dbPath, "plain"], { stdio: ["ignore", "pipe", "pipe"] });
  const exitP = new Promise((r2) => v.on("exit", r2));
  const timeoutP = new Promise((r2) => setTimeout(() => r2("TIMEOUT"), 4000));
  const res = await Promise.race([exitP.then(() => "EXIT"), timeoutP]);
  if (res === "TIMEOUT") v.kill("SIGKILL");
  console.log(`trial${i}: ${res} in ${Date.now() - t0}ms`);
}
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);
