// M-003 stall diagnostic: reproduce matrix-exact stall, but capture the stalled
// verifier's stack sample before giving up.
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const WRITER = new URL("./writer-child.mjs", import.meta.url).pathname;
const VERIFIER = new URL("./verify-child.mjs", import.meta.url).pathname;
const large = process.argv[2] === 'large';
const enc = process.argv[3] === 'enc';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "realmcrash-"));
const dbPath = path.join(dir, "crash.realm");
const writer = spawn("node", [WRITER, dbPath, enc ? "enc" : "plain", large ? "large" : "tiny"], { stdio: ["ignore", "pipe", "pipe"] });
let acked = 0;
writer.stdout.on("data", (d) => {
  for (const line of String(d).split("\n")) if (line.startsWith("ACK ")) acked = Math.max(acked, parseInt(line.slice(4), 10));
});
const exitP = new Promise((r) => writer.on("exit", r));
const delay = 100 + Math.floor(Math.random() * 300);
await new Promise((r) => setTimeout(r, delay));
writer.kill("SIGKILL");
await exitP;
await new Promise((r) => setTimeout(r, 150));
console.log(`writer killed after ${delay}ms acked=${acked}, spawning verifier...`);
const vt0 = Date.now();
const v = spawn("node", [VERIFIER, dbPath, enc ? "enc" : "plain"], { stdio: ["ignore", "pipe", "pipe"] });
let out = "", err = "";
v.stdout.on("data", (d) => (out += d));
v.stderr.on("data", (d) => (err += d));
// after 8s, if still running: sample the verifier stack
await new Promise((r) => setTimeout(r, 8000));
if (v.exitCode === null && !v.killed) {
  console.log(`STALL confirmed after 8s — sampling verifier pid ${v.pid}`);
  const sample = spawn("sample", [String(v.pid), "3"], { stdio: ["ignore", "pipe", "pipe"] });
  let sout = "";
  sample.stdout.on("data", (d) => (sout += d));
  await new Promise((r) => sample.on("exit", r));
  // extract interesting frames
  const lines = sout.split("\n");
  const interesting = lines.filter(l => /realm|Realm|pthread_mutex|msync|fsync|fcntl|flock|__open|stat|write|read\b|kevent|usleep|nanosleep|psynch/.test(l));
  console.log("--- interesting stack lines:");
  console.log(interesting.slice(0, 40).join("\n"));
  console.log("--- total threads seen:", (sout.match(/Thread /g) || []).length);
  fs.writeFileSync(path.join(dir, "sample.txt"), sout);
  console.log("full sample at", path.join(dir, "sample.txt"));
  // don't kill — leave for manual inspection; report pid
  console.log("verifier still running pid", v.pid, "dbPath", dbPath);
} else {
  console.log(`verifier completed in ${Date.now() - vt0}ms:`, out.trim().split("\n").pop());
}
