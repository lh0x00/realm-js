// Q-005 — production-realistic scenario benchmarks.
// Parameter derivation documented per scenario. Run: node scenarios.mjs [name] [--quick]
// Unlike microbenchmarks (W1-W9 measure mechanism costs), these measure end-to-end
// application-shaped behavior: mixed operations, realistic object shapes, live queries.
import Realm from "realm";
import * as fs from "fs";

const QUICK = process.argv.includes('--quick');
const only = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null;
const scale = QUICK ? 0.2 : 1.0;

function fresh(p) {
  fs.rmSync(p, { force: true }); fs.rmSync(p + '.lock', { force: true });
  fs.rmSync(p + '.management', { recursive: true, force: true });
}
function stats(times) {
  times.sort((a, b) => a - b);
  const sum = times.reduce((a, b) => a + b, 0);
  return { mean: sum / times.length, p50: times[Math.floor(times.length * 0.5)], p95: times[Math.floor(times.length * 0.95)] };
}
const results = {};

// ---------------------------------------------------------------------------
// S1 message-list-scroll: chat application shape.
// Derivation: messages ~120-800 bytes serialized (text + sender + timestamp +
// status refs). Scroll = live-query snapshot reads over a growing collection,
// interleaved with incoming-message commits at messaging cadence (~1-5/sec human,
// bursts to 50/sec in active group chats — we use burst cadence to stress).
// Realism-critical features: live results re-evaluation per commit, object
// materialization during scroll, write-read interleave on one instance.
// ---------------------------------------------------------------------------
function s1() {
  const p = '/tmp/scn-msg.realm';
  fresh(p);
  const schema = [{
    name: 'Message',
    properties: {
      id: 'int', conversationId: 'int', senderId: 'int', text: 'string',
      sentAt: 'date', status: 'string', replyTo: 'int?'
    },
    primaryKey: 'id',
  }];
  const realm = new Realm({ path: p, schema });
  const N_SEED = Math.floor(2000 * scale) || 400;
  const N_SCROLL = Math.floor(300 * scale) || 60;
  const N_INCOMING = Math.floor(100 * scale) || 20;

  // seed history in batches (initial sync download shape: large transactions)
  let id = 0;
  const t0 = performance.now();
  for (let b = 0; b < 10; b++) {
    realm.write(() => {
      for (let i = 0; i < N_SEED / 10; i++) {
        realm.create('Message', {
          id: id++, conversationId: 1, senderId: id % 7,
          text: 'x'.repeat(60 + (id % 200)), sentAt: new Date(1700000000000 + id * 1000),
          status: 'read', replyTo: id % 11 === 0 ? id - 5 : null,
        });
      }
    });
  }
  const ingestMs = performance.now() - t0;

  const msgs = realm.objects('Message').filtered('conversationId = 1 SORT(sentAt DESCENDING)');
  // scroll: materialize windows of 30 messages, interleaved with incoming commits
  const scrollTimes = [];
  const writeTimes = [];
  let lastText = '';
  for (let s = 0; s < N_SCROLL; s++) {
    if (s % 3 === 0 && s / 3 < N_INCOMING) {
      const tw = performance.now();
      realm.write(() => {
        realm.create('Message', {
          id: id++, conversationId: 1, senderId: 3, text: 'incoming ' + 'y'.repeat(100),
          sentAt: new Date(), status: 'delivered', replyTo: null,
        });
      });
      writeTimes.push(performance.now() - tw);
    }
    const t = performance.now();
    const offset = (s * 7) % Math.max(1, msgs.length - 30);
    for (let i = offset; i < offset + 30 && i < msgs.length; i++) {
      const m = msgs[i];
      lastText = m.text + m.status + m.sentAt.getTime(); // materialize fields
    }
    scrollTimes.push(performance.now() - t);
  }
  const fileBytes = fs.statSync(p).size;
  results['S1-message-list-scroll'] = {
    ingestMsPer1k: ingestMs / (N_SEED / 1000),
    scroll: stats(scrollTimes), incomingWrite: stats(writeTimes),
    fileBytes, objects: msgs.length, checksum: lastText.length,
  };
  realm.close();
}

// ---------------------------------------------------------------------------
// S2 sync-ingestion: write-heavy download-application shape.
// Derivation: sync applies changesets in small batches (server-side batching
// typically 10-100 objects/changeset); objects have mixed field types with
// indexes; continuous load over minutes. We measure per-batch commit latency
// under realistic object shapes — this is the writeAsync target workload.
// ---------------------------------------------------------------------------
function s2() {
  const p = '/tmp/scn-sync.realm';
  fresh(p);
  const schema = [{
    name: 'Doc',
    properties: {
      id: 'int', owner: 'string', title: 'string', body: 'string',
      created: 'date', modified: 'date', version: 'int', tags: 'string[]'
    },
    primaryKey: 'id',
  }];
  const realm = new Realm({ path: p, schema });
  const BATCHES = Math.floor(150 * scale) || 30;
  const PER_BATCH = 20;
  const batchTimes = [];
  let id = 0;
  for (let b = 0; b < BATCHES; b++) {
    const t = performance.now();
    realm.write(() => {
      for (let i = 0; i < PER_BATCH; i++) {
        realm.create('Doc', {
          id: id++, owner: 'user' + (id % 50), title: 'Document ' + id,
          body: 'z'.repeat(200 + (id % 500)), created: new Date(), modified: new Date(),
          version: 1, tags: ['a' + (id % 5), 'b' + (id % 3)],
        });
      }
    });
    batchTimes.push(performance.now() - t);
  }
  results['S2-sync-ingestion'] = {
    batchCommit: stats(batchTimes), objectsPerSec: (BATCHES * PER_BATCH) / (batchTimes.reduce((a, b) => a + b, 0) / 1000),
    fileBytes: fs.statSync(p).size,
  };
  realm.close();
}

// ---------------------------------------------------------------------------
// S3 mixed-ttl-churn: cache-shaped create/delete at steady population.
// Derivation: TTL caches (image metadata, session state, API caches) hold a
// bounded population with continuous turnover; stress freelist reuse and
// fragmentation — direct D-002 evidence. File-size hysteresis is a key output.
// ---------------------------------------------------------------------------
function s3() {
  const p = '/tmp/scn-ttl.realm';
  fresh(p);
  const schema = [{
    name: 'CacheEntry',
    properties: { key: 'string', payload: 'string', expiresAt: 'date', size: 'int' },
    primaryKey: 'key',
  }];
  const realm = new Realm({ path: p, schema });
  const POP = Math.floor(1500 * scale) || 300;
  const CYCLES = Math.floor(400 * scale) || 80;
  const TURNOVER = 50; // objects created+expired per cycle
  // initial population
  realm.write(() => {
    for (let i = 0; i < POP; i++) {
      realm.create('CacheEntry', { key: 'k' + i, payload: 'p'.repeat(150 + (i % 100)), expiresAt: new Date(Date.now() + 60000), size: 200 });
    }
  });
  const sizeAfterSeed = fs.statSync(p).size;
  const cycleTimes = [];
  let counter = POP;
  for (let cy = 0; cy < CYCLES; cy++) {
    const t = performance.now();
    realm.write(() => {
      // expire oldest TURNOVER entries, create TURNOVER fresh ones
      for (let i = 0; i < TURNOVER; i++) {
        const victim = realm.objectForPrimaryKey('CacheEntry', 'k' + (counter - POP + ((cy * TURNOVER + i) % POP)));
        if (victim) realm.delete(victim);
        realm.create('CacheEntry', { key: 'k' + counter++, payload: 'p'.repeat(150 + (counter % 100)), expiresAt: new Date(Date.now() + 60000), size: 200 });
      }
    });
    cycleTimes.push(performance.now() - t);
  }
  const sizeAfterChurn = fs.statSync(p).size;
  results['S3-mixed-ttl-churn'] = {
    cycleCommit: stats(cycleTimes),
    hysteresisRatio: sizeAfterChurn / sizeAfterSeed,
    sizeAfterSeed, sizeAfterChurn,
    liveObjects: realm.objects('CacheEntry').length,
  };
  realm.close();
}

// ---------------------------------------------------------------------------
// S4 browse-detail-read: read-only navigation shape.
// Derivation: master-detail browsing — list query + random-access detail reads
// by primary key with field materialization. Zero writes. Isolates read-path
// cost: query execution, object accessor overhead, schema mediation.
// ---------------------------------------------------------------------------
function s4() {
  const p = '/tmp/scn-read.realm';
  fresh(p);
  const schema = [{
    name: 'Product',
    properties: {
      id: 'int', name: 'string', category: 'string', price: 'double',
      description: 'string', inStock: 'bool', rating: 'double'
    },
    primaryKey: 'id',
  }];
  const realm = new Realm({ path: p, schema });
  const N = Math.floor(3000 * scale) || 600;
  realm.write(() => {
    for (let i = 0; i < N; i++) {
      realm.create('Product', {
        id: i, name: 'Product ' + i, category: 'cat' + (i % 20), price: 9.99 + i % 100,
        description: 'd'.repeat(300), inStock: i % 3 !== 0, rating: (i % 50) / 10,
      });
    }
  });
  const listTimes = [];
  const detailTimes = [];
  const rounds = Math.floor(200 * scale) || 40;
  for (let r = 0; r < rounds; r++) {
    const t = performance.now();
    const items = realm.objects('Product').filtered('category = $0', 'cat' + (r % 20));
    let count = items.length; // force evaluation
    listTimes.push(performance.now() - t);
    const td = performance.now();
    for (let d = 0; d < 10; d++) {
      const prod = realm.objectForPrimaryKey('Product', (r * 10 + d) % N);
      if (prod) { const x = prod.name + prod.description.length + prod.price; count += x.length; }
    }
    detailTimes.push((performance.now() - td) / 10);
    if (count < 0) throw new Error('impossible');
  }
  results['S4-browse-detail-read'] = {
    listQuery: stats(listTimes), detailReadPerObject: stats(detailTimes),
  };
  realm.close();
}

const scenarios = { 'S1-message-list-scroll': s1, 'S2-sync-ingestion': s2, 'S3-mixed-ttl-churn': s3, 'S4-browse-detail-read': s4 };
for (const [name, fn] of Object.entries(scenarios)) {
  if (only && name !== only) continue;
  fn();
}
fs.writeSync(1, JSON.stringify({ ts: new Date().toISOString(), scale, results }, null, 1) + '\n');
process.exit(0);
