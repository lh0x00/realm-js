<div align="center">

# realmz

**A performance-hardened community fork of [Realm](https://github.com/realm/realm-js) —
the embedded database for JavaScript, with a reworked commit path.**

[![npm version](https://img.shields.io/npm/v/realmz)](https://www.npmjs.com/package/realmz)
[![release](https://img.shields.io/github/v/release/lh0x00/realm-js)](https://github.com/lh0x00/realm-js/releases)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](https://github.com/lh0x00/realm-js/blob/feature/storage-engine-hardening/LICENSE)

</div>

---

MongoDB deprecated the Realm SDKs in September 2024 and stopped investing in the
storage engine years before that. `realmz` continues where the upstream left off:
same API, same file format, same battle-tested core — with the commit machinery
rebuilt from first principles and measured, end to end, on real hardware.

```
npm install realmz
```

Drop-in replacement for `realm`. If your code works with Realm 12.x, it works with realmz.

```diff
- import Realm from "realm";
+ import Realm from "realmz";
```

## What you get

### `writeAsync()` — commits that don't block your event loop

Upstream Realm executes every commit — including the disk sync — **on the JS thread**.
A 5 ms commit is 5 ms of frozen UI, frozen event loop, frozen everything.

`writeAsync` moves the commit onto Realm's scheduler thread, batches bursts of up to
**20 commits into a single disk-sync round**, and resolves the promise strictly *after*
the commit reaches durable storage:

```js
await realm.writeAsync(() => {
  realm.create("Message", { id: 1, text: "durable before this line runs" });
});
// commit is on disk here — and your event loop never felt it
```

### `REALM_SYNC_PROTOCOL=minimal2` — a commit path with the redundancy measured out

The upstream commit protocol issues window-granularity `msync(MS_SYNC)` rounds that
scan whole memory windows regardless of how much actually changed — sequentially,
per window, per commit. Profiling showed these rounds are coverage-redundant on
macOS (and worse on Linux, where each `msync` is a full `fdatasync` equivalent).

`minimal2` eliminates them while preserving identical ordering and durability
guarantees:

```bash
REALM_SYNC_PROTOCOL=minimal2 node app.js
```

### Everything else you already know

Objects as objects, not ORM rows. Live queries. Encryption at rest (AES-256).
Relationships, migrations, notifications. The full Realm feature set, unchanged.

## Benchmarks

Measured on Apple M4, macOS, Node 20 — frozen workload definitions
([`bench/WORKLOADS.md`](https://github.com/lh0x00/realm-js/blob/feature/storage-engine-hardening/bench/WORKLOADS.md)), 300 measured iterations per cell,
same hardware, same binary except the commit protocol.
**Small-commit latency, p50 — lower is better:**

| workload | upstream (legacy) | realmz `minimal2` | speedup |
|---|---:|---:|---:|
| W1 — tiny object per commit | 786 µs | **273 µs** | **2.9×** |
| W7 — create+delete churn | 833 µs | **268 µs** | **3.1×** |
| W1 — tiny, AES-256 encrypted | 2552 µs | **2071 µs** | **1.2×** |
| W2 — 1000 objects per commit | 20.8 ms | 21.3 ms | ~1× parity |

`writeAsync` throughput, 20-commit burst — batching amortizes the durability cost:

| | total wall time |
|---|---:|
| 20 × `write()` (serial, blocking) | 11.7 ms |
| 20 × `writeAsync()` (burst, batched) | **5.8 ms** |

How to read these numbers honestly:

- **The win is in commit latency, not bulk throughput.** Large batches (W2) are
  dominated by object materialization and memcpy, not the sync machinery — parity
  there is expected, not a disappointment.
- Numbers are single-platform (macOS/arm64). Ratios transfer better than absolute
  values; Linux measurements are pending on the roadmap.
- The durability contract is unchanged: commits are ordered and survive process
  crashes. Like upstream — and like default SQLite — power-loss durability
  (`F_FULLFSYNC` semantics) is *not* on the commit path; that costs ~4 ms/commit
  on this hardware, which is why nothing mobile does it.
- Full methodology, raw data, and the 10-artifact research series behind these
  patches: [`research/storage-durability/`](https://github.com/lh0x00/realm-js/tree/feature/storage-engine-hardening/research/storage-durability).

## Platform support

Prebuilt binaries download automatically at install time — no toolchain needed:

| platform | status |
|---|---|
| macOS arm64 (Apple Silicon) | ✅ prebuilt |
| macOS x64 (Intel) | ✅ prebuilt |
| Linux x64 | ✅ prebuilt |
| Windows x64 | 🚧 CI diagnosis in progress |
| React Native | ⚠️ unvalidated — upstream compat layer not yet rebased |

Node.js 18+. Electron supported wherever prebuilds cover.

## Why a fork?

The upstream [`realm/realm-js`](https://github.com/realm/realm-js) repository is
archived-in-all-but-name: deprecation banner, maintenance-only versioning, zero
storage-engine development. The core is excellent engineering — but its commit
path was written for hardware and kernels of a decade ago, and nobody was going
to modernize it.

realmz is that modernization, done the careful way: every change hypothesis-driven,
measured before and after, crash-tested, and documented. 20 surgical patches to
`realm-core`, each with its own evidence trail. The research series in
[`research/storage-durability/`](https://github.com/lh0x00/realm-js/tree/feature/storage-engine-hardening/research/storage-durability) is the full story —
profiling methodology, kernel-source-level analysis of what `msync`/`fsync`/`fdatasync`
actually do on each platform, and the optimization roadmap for what comes next.

## Versioning honesty

realmz `12.15.x` is built on upstream **v12.15.0** — the last real feature release.
The npm `realm@20.x` line is maintenance/compat versioning of the same engine,
not engine development. We keep upstream's base version visible in ours so you
always know exactly what you're standing on.

## Development

```bash
git clone --recursive https://github.com/lh0x00/realm-js.git
cd realm-js && npm install
```

Releases are tag-triggered CI: linux binaries build in GitHub Actions, macOS
binaries are cross-compiled and attached, npm publish is automatic. See
[`.github/workflows/hardened-release.yml`](https://github.com/lh0x00/realm-js/blob/feature/storage-engine-hardening/.github/workflows/hardened-release.yml).

## License

Apache-2.0, inherited from upstream. Realm is a trademark of MongoDB, Inc.;
this fork is not affiliated with or endorsed by MongoDB.
