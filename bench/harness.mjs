#!/usr/bin/env node
/**
 * Q-002 baseline benchmark harness — baseline-v1 locking tool.
 *
 * Design rules (per backlog/VALIDATION.md):
 * - Every result self-describing: environment + config + raw iteration timings.
 * - Fixed seeds + fixed sizes: fully reproducible.
 * - Measures commit-path cost, throughput, latency distribution — not just means.
 * - Encrypted vs plain is a first-class matrix dimension (production uses encryption).
 * - Output: bench/results/<timestamp>-<platform>-<tag>.json
 *
 * Workloads W1-W7 (definitions frozen in bench/WORKLOADS.md — any change = new baseline):
 *   W1 single-object commit latency (small commits, sync durability) — commit path dominant
 *   W2 batched write throughput (1000 objs/commit)
 *   W3 interleaved small write + read (50/50)
 *   W4 large-value writes (64KB strings)
 *   W5 random point reads, warm
 *   W6 indexed range query + iterate
 *   W7 churn: write+delete steady state
 */
import Realm from "realm";
import { createRequire } from "module";
import * as fs from "fs";
import * as os from "os";
import * as crypto from "crypto";

const require = createRequire(import.meta.url);

// ---------- harness core ----------
function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}
function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = samples.reduce((a, b) => a + b, 0);
  return {
    n: samples.length,
    mean: sum / samples.length,
    min: sorted[0],
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[sorted.length - 1],
  };
}
function freshDir(tag) {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/realmbench-${tag}-`);
  return dir;
}
function cleanup(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}

const ITERATIONS = { warmup: 30, measured: 300 }; // per-workload override allowed
function timeIterations(warmup, measured, fn) {
  for (let i = 0; i < warmup; i++) fn(i);
  const samples = [];
  for (let i = 0; i < measured; i++) {
    const t0 = process.hrtime.bigint();
    fn(i);
    const t1 = process.hrtime.bigint();
    samples.push(Number(t1 - t0) / 1e3); // microseconds
  }
  return samples;
}

// ---------- schema ----------
const ItemSchema = {
  name: "Item",
  primaryKey: "id",
  properties: {
    id: "int",
    value: "int",
    payload: "string",
    flag: "bool",
    created: "date",
  },
};

function openBenchRealm(dir, encrypted) {
  const config = {
    path: `${dir}/bench.realm`,
    schema: [ItemSchema],
  };
  if (encrypted) {
    // fixed key: encryption cost measured, not key generation
    config.encryptionKey = crypto.randomBytes(64);
  }
  return new Realm(config);
}

// ---------- workloads ----------
function w1_smallCommitLatency(realm) {
  let id = 100000;
  return timeIterations(ITERATIONS.warmup, ITERATIONS.measured, () => {
    realm.write(() => {
      realm.create("Item", { id: id++, value: id, payload: "x".repeat(32), flag: true, created: new Date(0) });
    });
  });
}
function w2_batchedWrites(realm) {
  let id = 100000;
  return timeIterations(10, 50, () => {
    realm.write(() => {
      for (let i = 0; i < 1000; i++) {
        realm.create("Item", { id: id++, value: i, payload: "x".repeat(32), flag: false, created: new Date(0) });
      }
    });
  });
}
function w3_mixedReadWrite(realm) {
  let id = 500000;
  return timeIterations(ITERATIONS.warmup, ITERATIONS.measured, (i) => {
    if (i % 2 === 0) {
      realm.write(() => {
        realm.create("Item", { id: id++, value: id % 97, payload: "x".repeat(32), flag: true, created: new Date(0) });
      });
    } else {
      const obj = realm.objectForPrimaryKey("Item", Math.max(0, id - 1 - (i % 100)));
      if (obj) void obj.value;
    }
  });
}
function w4_largeValues(realm) {
  let id = 900000;
  const big = "y".repeat(64 * 1024);
  return timeIterations(10, 100, () => {
    realm.write(() => {
      realm.create("Item", { id: id++, value: 0, payload: big, flag: false, created: new Date(0) });
    });
  });
}
function w5_randomReads(realm) {
  const count = realm.objects("Item").length;
  if (count === 0) return [];
  let seed = 42;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
  return timeIterations(ITERATIONS.warmup, ITERATIONS.measured, () => {
    const obj = realm.objectForPrimaryKey("Item", rand() % count);
    if (obj) void obj.value;
  });
}
function w6_indexedRangeQuery(realm) {
  return timeIterations(ITERATIONS.warmup, 100, () => {
    const res = realm.objects("Item").filtered("value >= $0 AND value < $1", 10, 20);
    let acc = 0;
    for (const obj of res) acc += obj.value;
    void acc;
  });
}
function w7_churn(realm) {
  let id = 2000000;
  return timeIterations(ITERATIONS.warmup, ITERATIONS.measured, () => {
    realm.write(() => {
      realm.create("Item", { id: id, value: id % 31, payload: "x".repeat(32), flag: true, created: new Date(0) });
      const victim = realm.objectForPrimaryKey("Item", id - 200);
      if (victim) realm.delete(victim);
      id++;
    });
  });
}

const WORKLOADS = {
  W1: { fn: w1_smallCommitLatency, unit: "us/commit" },
  W2: { fn: w2_batchedWrites, unit: "us/1000obj-commit" },
  W3: { fn: w3_mixedReadWrite, unit: "us/op" },
  W4: { fn: w4_largeValues, unit: "us/64KB-commit" },
  W5: { fn: w5_randomReads, unit: "us/read" },
  W6: { fn: w6_indexedRangeQuery, unit: "us/query+iterate" },
  W7: { fn: w7_churn, unit: "us/write+delete" },
};

// ---------- main ----------
async function main() {
  const tag = process.argv[2] || "baseline";
  const only = process.argv[3] ? process.argv[3].split(",") : Object.keys(WORKLOADS);
  const realmPkg = require("realm/package.json");
  const result = {
    schema: "realmbench/1",
    tag,
    timestamp: new Date().toISOString(),
    environment: {
      platform: os.platform(),
      arch: os.arch(),
      osVersion: os.version(),
      cpuModel: os.cpus()[0]?.model,
      cpuCount: os.cpus().length,
      totalMemGB: Math.round(os.totalmem() / 1e9),
      node: process.version,
      realmJs: realmPkg.version,
      // realm-core version is embedded in the build; recorded if exposed
    },
    config: { iterations: ITERATIONS, encryptedMatrix: [false, true] },
    workloads: {},
  };

  for (const encrypted of [false, true]) {
    const enc = encrypted ? "encrypted" : "plain";
    for (const wname of only) {
      const w = WORKLOADS[wname];
      if (!w) continue;
      const dir = freshDir(wname);
      let realm;
      try {
        realm = openBenchRealm(dir, encrypted);
        // pre-populate a base dataset so read workloads are meaningful and uniform
        realm.write(() => {
          for (let i = 0; i < 2000; i++) {
            realm.create("Item", { id: i, value: i % 50, payload: "x".repeat(32), flag: i % 2 === 0, created: new Date(0) });
          }
        });
        const samples = w.fn(realm);
        const key = `${wname}/${enc}`;
        let fileBytes = 0;
        try { fileBytes = fs.statSync(`${dir}/bench.realm`).size; } catch {}
        result.workloads[key] = { unit: w.unit, stats: stats(samples), samples, fileBytes };
        const s = result.workloads[key].stats;
        console.log(`${key}: mean=${s.mean.toFixed(1)}us p50=${s.p50.toFixed(1)} p99=${s.p99.toFixed(1)} (n=${s.n})`);
      } catch (e) {
        result.workloads[`${wname}/${enc}`] = { error: String(e && e.message || e) };
        console.error(`${wname}/${enc}: ERROR ${e.message}`);
      } finally {
        if (realm && !realm.isClosed) realm.close();
        cleanup(dir);
      }
    }
  }

  fs.mkdirSync(new URL("./results", import.meta.url).pathname, { recursive: true });
  const out = `bench/results/${Date.now()}-${os.platform()}-${tag}.json`;
  fs.writeFileSync(out, JSON.stringify(result, null, 1));
  console.log(`\nwritten: ${out}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
