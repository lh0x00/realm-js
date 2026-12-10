// M-003 mechanism test: does post-kill recovery time scale with commit count at kill time?
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const WRITER = new URL("./writer-child.mjs", import.meta.url).pathname;

async function trial(killDelayMs, size) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recscale-"));
  const dbPath = path.join(dir, "crash.realm");
  const writer = spawn("node", [WRITER, dbPath, "plain", size], { stdio: ["ignore", "pipe", "pipe"] });
  let acked = 0;
  writer.stdout.on("data", (d) => {
    for (const line of String(d).split("\n")) if (line.startsWith("ACK ")) acked = Math.max(acked, parseInt(line.slice(4), 10));
  });
  const exitP = new Promise((r) => writer.on("exit", r));
  await new Promise((r) => setTimeout(r, killDelayMs));
  writer.kill("SIGKILL");
  await exitP;
  await new Promise((r) => setTimeout(r, 150));
  // measure FIRST open (recovery) precisely in-process for timing fidelity
  const t0 = performance.now();
  const Realm = (await import("realm")).default;
  const realm = new Realm({ path: dbPath, schema: [{ name: "Rec", primaryKey: "id", properties: { id: "int", payload: "string", crc: "int" } }] });
  const openMs = performance.now() - t0;
  const count = realm.objects("Rec").length;
  realm.close();
  fs.rmSync(dir, { recursive: true, force: true });
  return { size, killDelayMs, acked, count, openMs: Math.round(openMs) };
}

for (const size of ["tiny", "large"]) {
  for (const delay of [150, 300, 600]) {
    const r = await trial(delay, size);
    console.log(`${r.size} kill@${r.killDelayMs}ms acked=${r.acked} count=${r.count} openMs=${r.openMs}`);
  }
}
process.exit(0);
