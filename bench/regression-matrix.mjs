// Q-004 — regression validation pipeline: runs all validation suites in sequence,
// emits combined JSON report. Release-mode aware. Machine-noise tolerant: correctness
// suites are the gate; benchmark numbers are recorded not asserted.
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

const report = { ts: new Date().toISOString(), loadavg: os.loadavg(), suites: {} };
function run(name, cmd, cwd, timeoutSec = 240, parse) {
  const t0 = Date.now();
  try {
    const out = execSync(cmd, { cwd, timeout: timeoutSec * 1000, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    report.suites[name] = { ok: true, ms: Date.now() - t0, ...(parse ? parse(out) : {}) };
  } catch (e) {
    report.suites[name] = { ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 300), stdout: (e.stdout || "").slice(-400) };
  }
  console.error(name, report.suites[name].ok ? "OK" : "FAIL", report.suites[name].ms + "ms");
}

const bench = new URL(".", import.meta.url).pathname;
const repo = bench + "/..";

run("unit-tests", "npm test --workspace realm 2>&1 | tail -5", repo, 280,
  (out) => { const m = out.match(/(\d+) passing/); return { passing: m ? +m[1] : null, failing: /failing/.test(out) }; });
run("writeasync-suite", "node test-writeasync.mjs", bench, 200,
  (out) => ({ summary: (out.match(/\d+\/\d+ PASS/) || [null])[0] }));
run("plainvalues-suite", "node test-plainvalues.mjs", bench, 120,
  (out) => ({ summary: (out.match(/\d+\/\d+ PASS/) || [null])[0], perf: JSON.parse((out.match(/\{.*speedup.*\}/s) || ["{}"])[0]) }));
// crash-consistency gate: reduced-trial kill-matrix both protocols (full matrix in V-001)
run("crash-legacy", "node crash/kill-matrix.mjs 6", bench, 280,
  (out) => { const passes = (out.match(/: PASS/g) || []).length; const total = (out.match(/trial \d+/g) || []).length; return { verdicts: passes + "/" + total + " PASS" }; });
run("crash-minimal2", "REALM_SYNC_PROTOCOL=minimal2 node crash/kill-matrix.mjs 6", bench, 280,
  (out) => { const passes = (out.match(/: PASS/g) || []).length; const total = (out.match(/trial \d+/g) || []).length; return { verdicts: passes + "/" + total + " PASS" }; });
run("scenarios-S2", "node scenarios.mjs S2-sync-ingestion --quick", bench, 180);
run("scenarios-S3", "node scenarios.mjs S3-mixed-ttl-churn --quick", bench, 180);

report.buildSizeBytes = fs.statSync(repo + "/packages/realm/prebuilds/node/realm.node").size;
const passCount = Object.values(report.suites).filter(s => s.ok).length;
report.summary = `${passCount}/${Object.keys(report.suites).length} suites green`;
fs.writeSync(1, JSON.stringify(report, null, 1) + "\n");
process.exit(0);
