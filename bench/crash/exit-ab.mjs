// A/B: exit behavior after opening (A) clean-shutdown db vs (B) crash-killed db
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const WRITER = new URL("./writer-child.mjs", import.meta.url).pathname;
const VERIFIER = new URL("./verify-child.mjs", import.meta.url).pathname;

async function setup(crashed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exitab-"));
  const dbPath = path.join(dir, "crash.realm");
  const writer = spawn("node", [WRITER, dbPath, "plain", "tiny"], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((r) => setTimeout(r, 300));
  if (crashed) {
    writer.kill("SIGKILL");
  } else {
    writer.kill("SIGTERM"); // graceful-ish; even SIGTERM may be unclean — better: let writer exit cleanly?
  }
  await new Promise((r) => writer.on("exit", r));
  await new Promise((r) => setTimeout(r, 150));
  return { dir, dbPath };
}

async function probeExit(dbPath, label) {
  const t0 = Date.now();
  const v = spawn("node", [VERIFIER, dbPath, "plain"], { stdio: ["ignore", "pipe", "pipe"] });
  let outAt = null;
  v.stdout.on("data", () => { if (!outAt) outAt = Date.now() - t0; });
  const exitP = new Promise((r) => v.on("exit", r));
  const timeoutP = new Promise((r) => setTimeout(() => r("TIMEOUT"), 5000));
  const res = await Promise.race([exitP.then(() => "EXITED"), timeoutP]);
  const elapsed = Date.now() - t0;
  if (res === "TIMEOUT") v.kill("SIGKILL");
  console.log(`${label}: output at ${outAt}ms, process ${res} after ${elapsed}ms`);
}

// case A: SIGTERM'd writer (still unclean shutdown potentially — but tests the not-SIGKILLed path)
// Better case A: writer that closes properly. Use inline create+close instead:
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exitab-clean-"));
  const dbPath = path.join(dir, "crash.realm");
  const Realm = (await import("realm")).default;
  const r = new Realm({ path: dbPath, schema: [{ name: "Rec", primaryKey: "id", properties: { id: "int", payload: "string", crc: "int" } }] });
  r.write(() => r.create("Rec", { id: 0, payload: "x", crc: 0 }));
  r.close();
  await probeExit(dbPath, "clean-shutdown db");
  fs.rmSync(dir, { recursive: true, force: true });
}
// case B: SIGKILLed writer
for (let i = 0; i < 2; i++) {
  const { dir, dbPath } = await setup(true);
  await probeExit(dbPath, `crash-killed db #${i}`);
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
