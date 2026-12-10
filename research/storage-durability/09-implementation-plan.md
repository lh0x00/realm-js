# Implementation Plan — Realm Storage/Persistence Optimization
## Derived from research artifacts 00-08 · Constraints: all platforms · encryption in production · fork tolerated · STRICT durability mandatory

## 0. Governing constraints and their consequences

| Constraint | Consequence for design |
|------------|------------------------|
| Strict durability: acknowledged commits must never be lost | No durability-tier relaxation. BUT: grouped async commits are still allowed **because core completion callbacks fire strictly after `complete_async_commit()` finishes the disk sync** (verified: transaction.cpp → async_complete_writes cb ordering → shared_realm.cpp call_completion_callbacks). Acknowledged = durable is preserved. The only accepted semantic nuance: in-process readers may observe a version before it is durable (visibility≠acknowledgement) — inherent to batching and acceptable under strict durability since unacknowledged writes carry no durability promise. |
| Encryption in production | FIX-1 is a live correctness exposure — first workstream. OPT-4 (encrypted fsync dedup) high value since encrypted commits are the common case. |
| All platforms | Every sync-protocol change needs per-platform implementation + validation (no unified shortcut). Windows gets documented-contract-level design + ETW validation since no source access. |
| Fork tolerated | Full program available; still keep every change runtime/compile-time flaggable for rollback and A/B measurement. |

## Workstream W0 — Infrastructure (gate for everything else)

**W0.1 Fork + build setup** [S]
- Point `packages/realm/bindgen/vendor/realm-core` submodule at internal fork of realm-core v14.14.0 (pin base = cccb3ca).
- Verify build matrix locally: macOS arm64 (host), iOS simulator/device, Android (arm64), Linux x86_64, Windows — document toolchain gaps.

**W0.2 Benchmark harness** [M] — *measurement-first is a hard requirement*
- Location: `packages/realm/benchmarks/` (new) — node-based driver hitting the real binding, plus native microbench targets.
- Workloads: single-object commits; small-commit streams (100-1000 commits, 1-16KB dirty); large transactions (1-64MB dirty); bursty writes; encrypted × unencrypted; sustained-write tail latency.
- Metrics: p50/p95/p99/p99.9 commit latency, throughput, JS-thread blocking time (event-loop lag), file growth, plus platform tracers: macOS `xctrace`/signposts, Android Perfetto/bpftrace sync counting, Linux strace/bpftrace, Windows ETW.
- Baselines: current implementation, per-change A/B behind flags. **No optimization merges without before/after numbers on ≥2 platforms.**

**W0.3 Crash-consistency harness v1** [M]
- Deterministic commit-point injection: extend existing `SimulatedFailure` hooks in group_writer.cpp/encrypted flush path; kill-and-recover test asserting: file opens, version is N or N-1 (never partial), encrypted pages authenticate.
- v2 (later): write-reorder simulation shim recording write order and synthesizing crash images under device-cache reordering model.

## Workstream W1 — Encryption correctness and efficiency (highest priority: live production exposure)

**W1.1 FIX-1: IV/ciphertext ordering barrier** [S, correctness-first]
- Problem (SRC-verified): `AESCryptor::write` (encrypted_file_mapping.cpp ~L570-598) writes IV-table entry then ciphertext with no ordering; reordered landing after power loss → page authenticates against neither hmac generation → unrecoverable.
- Design: restructure flush so that per flush round (not per page): (1) all IV-table writes for the batch are issued; (2) one ordering barrier — reuse the existing per-round sync machinery: specifically perform IV writes, `fsync`/`F_BARRIERFSYNC` once, then ciphertext writes. Concretely: split `EncryptedFileMapping::do_flush()` into two passes over dirty pages — pass A writes IV metadata for all dirty pages, barrier, pass B writes ciphertext. One extra barrier per commit at most, sharing rounds that already exist.
- Alternative cheaper variant if measurements demand: single-write atomicity by co-locating IV+data (format change) — explicitly deferred, not in this plan.
- Validation: reordering fault injection (W0.3 v2), encrypted crash matrix on APFS+ext4.

**W1.2 OPT-4: dedupe per-window fsync** [S]
- `EncryptedFileMapping::do_sync` fsyncs the same fd once per window. Restructure: `sync_all_mappings` flush phase completes for all windows first, then exactly one fsync per file before barrier 1. Requires coordination point in WriteWindowMgr — same-file identity keyed dedup.
- Expected: fewer journal/flush rounds on Linux/Android; proportional to window count per commit (mobile 1MB windows → largest effect).
- Risk: low — fsync is file-scoped; ordering unchanged. Validate: syscall counting in bench harness.

**W1.3 Validation gate for W1**: encrypted commit latency non-inferior or better; crash matrix green; no format change (IV/HMAC layout untouched) → zero migration cost.

## Workstream W2 — Minimal correct sync protocol (contract-preserving)

Goal: implement per-platform minimal protocols proven in artifacts — same ordering semantics, same strict durability, less redundant work. All behind `REALM_SYNC_PROTOCOL=v2|v1` runtime fallback + compile-time guard.

**W2.1 macOS/iOS path** [M]
- Replace per-window msync(MS_SYNC) rounds with: optional msync(MS_ASYNC) pipelining kick for large dirty sets (measure-gated, may be dropped) → barrier 1 (proven to perform full writeout itself — measured residual fsync 0µs) → selector flip → barrier 2.
- Keep window msync ONLY where provably needed: none identified on macOS — barriers cover. Validate hard on iOS devices, including exFAT edge case document-only.
- Expected (measured proxy): small commit 256µs → ~57µs class.

**W2.2 Linux/Android path** [M]
- Replace per-window msync(MS_SYNC) — each a full fdatasync-equivalent (vfs_fsync_range) — with `sync_file_range(SYNC_FILE_RANGE_WRITE)` pipelining kicks per window (no wait, no journal trigger), then one file-wide fsync as ordering point X; flip; fdatasync/fsync as point Y.
- Use fdatasync where metadata persistence is not required (POSIX distinction, mtime irrelevant) — OPT-7.
- Careful: file extension commits change metadata — journal commit happens once naturally inside first full fsync; correct as long as ordering point is the file-wide fsync, which it is.
- Expected: N+2 flush rounds → 2; serialization of per-window waits eliminated.

**W2.3 Windows path** [S-M]
- Dedupe/merge FlushViewOfFile ranges across windows (adjacent-range merging), single FlushFileBuffers per ordering point (already file-scoped). Validate with ETW flush counting.

**W2.4 Validation gate**: crash-injection matrix green on APFS/ext4/F2FS/NTFS; syscall-count reduction verified (strace/bpftrace/ETW); latency/throughput improvement measured on ≥3 platforms incl. one low-end Android (eMMC); zero protocol-semantics change (reviewed diff of ordering points).

## Workstream W3 — writeAsync: strict-compatible grouped durability (throughput architecture)

**W3.1 Core audit of async machinery lifecycle** [S]
- Verify against our strictness requirement: completion callbacks fire post-durability (already verified at source). Edge audit: close-during-pending-sync (prepare_for_close states), error propagation (m_async_commit_has_failed → exception in callback), multiple Realm instances same file, write mutex handoff.

**W3.2 Binding exposure** [M]
- bindgen spec: add `async_begin_transaction`, `async_commit_transaction`, `async_cancel_transaction` (+ handle-based cancel where supported) to js_opt_in_spec.yml Realm methods; regenerate jsi/node templates.
- JS API design (Realm.ts):
  - `realm.writeAsync(fn, opts?): Promise<T>` — full async transaction; promise resolves after durability (post-sync callback), rejects on commit exception.
  - `realm.commitTransactionAsync(opts?)` counterpart for manual begin/commit flows.
  - Document explicitly: promise resolution = durable acknowledgment; other readers may observe the writes before resolution; batching window up to 20 commits shares one disk sync.
  - React Native: integrate via existing react_scheduler (already used for notifications); Node: libuv-aware scheduler already present in object-store usage — verify.
- No core behavior change — binding-only exposure of battle-tested machinery.

**W3.3 App-facing batching guidance** [S]
- Document write-coalescing patterns; optionally a small helper `realm.batchWrites()` that groups multiple mutation closures into one async transaction.

**W3.4 Validation gate**: throughput benchmark small-commit stream target ≈10-20× (measured proxy basis); event-loop lag reduction in RN scenario test; promise-ordering correctness test suite (completion ordering, error propagation, cancel paths, close-during-flight).

## Workstream W4 — Secondary optimizations (measurement-gated)

**W4.1 OPT-6 preallocation on Linux/Android** [S]
- fallocate geometric chunks at extension time; removes per-commit file-extension journal metadata cost on ext4; measure fragmentation+latency. Gate: Android ext4 device validation; skip platforms without benefit.

**W4.2 OPT-5 dirty-granularity tracking** [M, only if W2 leaves measurable residue]
- Track dirty subranges through existing write-barrier hooks; restrict writeout work to dirty extents. Evaluate after W2 measurements — may be unnecessary.

**W4.3 Durability watermark exposure** [S]
- Surface "latest durable version" observable to JS so apps can checkpoint their own state machines against persistence progress. Uses existing version tracking; observability feature, zero semantics change. Useful operationally even under strict durability (post-crash reconciliation diagnostics).

## Explicit non-goals (this plan, per constraints)

- No durability relaxation tiers (strict mandatory).
- No append-only commit-record format change (OPT-9) — revisit only if W1-W4 measurements leave the gap unjustified.
- No WAL addition, no custom page cache, no io_uring rewrite (would only move work, not reduce it, without batching redesign).
- No msync/barrier removal beyond the coverage-redundancy proofs in artifacts; ordering points X/Y are untouchable.

## Dependency-ordered execution sequence

```
W0.1 fork setup ──► W0.2 bench harness ──► baseline locked
       │                     │
W0.3 crash harness ◄─────────┘
       │
W1.1 FIX-1 ──► W1.2 dedup ──► W1.3 gate (encrypted correctness first — live exposure)
       │
W2.1/2.2/2.3 minimal sync protocol (parallel per platform) ──► W2.4 gate
       │
W3.1→W3.2 writeAsync binding ──► W3.4 gate     (can start in parallel with W2 — independent code areas)
       │
W4.x measurement-gated secondary work
```

Parallelization note: W1 (encryption layer) and W3 (binding layer) touch disjoint code and can run concurrently; W2 (sync protocol) should land after W1.1 to avoid rebasing the flush-path restructure.

## Risk register

| Risk | Mitigation |
|------|------------|
| Platform divergence of minimal protocol invalidates proof on some OS/fs combo | runtime flag `REALM_SYNC_PROTOCOL` + per-platform validation matrix + fallback to v1 |
| writeAsync misuse by app devs (assuming resolution=visibility) | API docs explicit; naming `writeAsync` returns promise resolving post-durability; TypeScript types discourage fire-and-forget |
| Encryption flush restructure introduces perf regression from extra barrier | amortize per-round not per-page; measure; the correctness fix is non-negotiable regardless |
| iOS device behavior differs from macOS measurements | validate on physical devices incl. low storage/memory pressure; Perfetto/signpost tracing |
| Fork maintenance burden (upstream deprecated) | pin base release; keep patches small, flag-guarded, and documented in fork PATCHES/ directory with per-patch rationale + validation evidence |
| Windows untestable internally | ETW-based validation minimum; contract-level conservatism (keep FlushFileBuffers semantics as-is) |

## Success metrics (per platform, vs baseline)

- Small-commit strict latency: ≥3× improvement (macOS proxy 4.5×).
- Encrypted commit syscall count: −50% at typical window counts.
- Small-commit throughput with writeAsync batching: 10-20×.
- JS-thread p99 blocking per commit: elimination of sync portion in async mode.
- Zero regression in crash-consistency matrix; zero file-format change; zero migration.
