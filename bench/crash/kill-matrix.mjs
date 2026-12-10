#!/usr/bin/env node
/**
 * Q-003 crash-consistency harness — v1: process-kill matrix (macOS first).
 *
 * Method: spawn a writer child process that performs deterministic commits in a
 * tight loop, SIGKILL it at random points, then validate the database:
 *   1. reopens without corruption/error
 *   2. all records of the last acknowledged commit present; records are never partial
 *   3. committed-prefix integrity: present ids form a prefix 0..K for some K (no holes)
 *      — because each commit writes exactly one sequentially-numbered record and the
 *      writer only acknowledges after write() returns (strict durability).
 *
 * This validates crash-consistency of the commit path end-to-end. It does NOT by
 * itself prove device-level write-ordering (that needs power-loss or reorder shim);
 * it proves the software protocol is correct given storage ordering, and catches
 * regressions in flush/recovery logic.
 *
 * Matrix: {plain, encrypted} × {tiny-commit, large-commit} × N trials.
 * Usage: node kill-matrix.mjs [trials=20]
 */
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const WRITER = new URL("./writer-child.mjs", import.meta.url).pathname;
const VERIFIER = new URL("./verify-child.mjs", import.meta.url).pathname;

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => {
      p.kill("SIGKILL");
      resolve({ code: null, signal: "TIMEOUT", out, err });
    }, opts.timeoutMs || 45000);
    p.on("exit", (code, signal) => { clearTimeout(timer); resolve({ code, signal, out, err }); });
  });
}

async function trial(encrypted, large, trialIdx) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "realmcrash-"));
  const dbPath = path.join(dir, "crash.realm");
  // start writer
  const writer = spawn("node", [WRITER, dbPath, encrypted ? "enc" : "plain", large ? "large" : "tiny"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let acked = -1;
  let werr = "";
  writer.stderr.on("data", (d) => (werr += d));
  writer.stdout.on("data", (d) => {
    // writer prints one line per acknowledged commit: "ACK <n>"
    for (const line of String(d).split("\n")) {
      if (line.startsWith("ACK ")) acked = Math.max(acked, parseInt(line.slice(4), 10));
    }
  });
  // random kill point: 5-400ms into writing
  const exitP = new Promise((r) => writer.on("exit", r));
  const delay = 100 + Math.floor(Math.random() * 300); // avoid init window: kill during first-open init is a separate scenario
  await new Promise((r) => setTimeout(r, delay));
  writer.kill("SIGKILL");
  await exitP;
  await new Promise((r) => setTimeout(r, 150)); // settle: let OS reap + release file locks
  // small settle, then verify
  const vt0 = Date.now();
  const v = await run("node", [VERIFIER, dbPath, encrypted ? "enc" : "plain"]);
  if (v.signal === "TIMEOUT") {
    const result = { trial: trialIdx, encrypted, large, delayMs: delay, acked, verdict: "OPEN-STALL", writerErr: werr.slice(-200), verifyMs: Date.now() - vt0 };
    fs.rmSync(dir, { recursive: true, force: true });
    return result;
  }
  let result;
  try {
    const report = JSON.parse(v.out.trim().split("\n").pop());
    // report: { opened, maxId, contiguous, count }
    const consistent = report.opened && report.contiguous && report.maxId <= acked + 1;
    const lostCommittedData = report.opened && report.maxId < acked;
    result = {
      trial: trialIdx, encrypted, large, delayMs: delay, acked, verifyMs: Date.now() - vt0,
      maxId: report.maxId, opened: report.opened, count: report.count, openError: report.error || null,
      verdict: lostCommittedData ? "DURABILITY-VIOLATION" : consistent ? "PASS" : "INCONSISTENT",
    };
  } catch (e) {
    result = { trial: trialIdx, encrypted, large, verdict: "VERIFY-ERROR", detail: v.out.slice(-300), err: v.err.slice(-300) };
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return result;
}

async function main() {
  const trials = parseInt(process.argv[2] || "20", 10);
  const results = [];
  for (let i = 0; i < trials; i++) {
    const encrypted = i % 2 === 1;
    const large = (i >> 1) % 2 === 1;
    const r = await trial(encrypted, large, i);
    results.push(r);
    console.log(`trial ${i} enc=${encrypted} large=${large}: ${r.verdict} (acked=${r.acked} maxId=${r.maxId} opened=${r.opened}${r.openError ? " err=" + String(r.openError).slice(0, 120) : ""})`);
  }
  const violations = results.filter((r) => r.verdict !== "PASS");
  const summary = {
    schema: "realmcrash/1",
    timestamp: new Date().toISOString(),
    trials: results.length,
    pass: results.filter((r) => r.verdict === "PASS").length,
    violations,
    results,
  };
  const resultsDir = new URL("../results", import.meta.url).pathname;
  fs.mkdirSync(resultsDir, { recursive: true });
  const out = `${resultsDir}/crash-${Date.now()}.json`;
  fs.writeFileSync(out, JSON.stringify(summary, null, 1));
  console.log(`\n${summary.pass}/${trials} PASS — written: ${out}`);
  process.exit(violations.length ? 1 : 0);
}
main();
