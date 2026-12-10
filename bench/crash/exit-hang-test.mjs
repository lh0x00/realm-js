// M-003 decisive test: does the verifier COMPLETE but fail to EXIT after crash-recovery open?
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const WRITER = new URL("./writer-child.mjs", import.meta.url).pathname;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exithang-"));
const dbPath = path.join(dir, "crash.realm");
const writer = spawn("node", [WRITER, dbPath, "plain", "tiny"], { stdio: ["ignore", "pipe", "pipe"] });
await new Promise((r) => setTimeout(r, 350));
writer.kill("SIGKILL");
await new Promise((r) => writer.on("exit", r));
await new Promise((r) => setTimeout(r, 150));
console.log("writer killed. spawning fresh verifier process...");

const VERIFIER = new URL("./verify-child.mjs", import.meta.url).pathname;
const vt0 = Date.now();
const v = spawn("node", [VERIFIER, dbPath, "plain"], { stdio: ["ignore", "pipe", "pipe"] });
let out = "";
let outAt = null;
v.stdout.on("data", (d) => { out += d; if (!outAt) outAt = Date.now() - vt0; });
// check state at intervals: has output been produced? has process exited?
for (const wait of [2000, 4000, 8000]) {
  await new Promise((r) => setTimeout(r, wait === 2000 ? 2000 : wait / 2));
  const alive = v.exitCode === null && !v.killed;
  console.log(`t+${Date.now() - vt0}ms: outputProduced=${outAt !== null ? 'yes at ' + outAt + 'ms' : 'NO'} processAlive=${alive}`);
  if (!alive) break;
}
if (v.exitCode === null && !v.killed) {
  console.log("PROCESS HANGING despite output state — sampling:");
  const s = spawn("sample", [String(v.pid), "2"]);
  let so = "";
  s.stdout.on("data", (d) => (so += d));
  await new Promise((r) => s.on("exit", r));
  // count realm threads
  const realmThreads = (so.match(/realm/gi) || []).length;
  console.log("realm-mentions in stack:", realmThreads);
  console.log("thread count:", (so.match(/Thread_\d+/g) || []).length);
  v.kill("SIGKILL");
}
console.log("final output:", out.trim().split("\n").pop() || "(none)");
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);
