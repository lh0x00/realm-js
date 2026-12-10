# Deep Research: RealmDB Storage I/O, Filesystems, Persistence, and Durability
## Executive Summary — 2026-12-09

**Scope executed:** source-driven investigation across realm-core (pinned cccb3ca = v14.14.0 exactly as realm-js uses), realm-js binding layer, Linux v6.12 kernel, XNU xnu-12377, SQLite master, LMDB mdb.master — plus controlled measurements on Apple M4/macOS 27/APFS. Documents 01-08 in this directory contain the full evidence.

## The five findings that matter most

### 1. The durability machinery Realm needs already exists — it is simply not exposed to JavaScript. [SRC]
realm-core object-store has production-grade async grouped commits: up to 20 commits batched per disk-sync round, synced on a helper thread, completion callbacks, close-state handling. Other SDKs use it. realm-js binds only the fully synchronous path, so **every `realm.write()` pays the entire persistence cost on the JS thread** — the most expensive possible arrangement, on the worst possible thread. This is the single highest-ROI fix available: binding work only, no core changes, no file-format changes, opt-in.

### 2. Realm's commit pays for redundant synchronization — measured 4.5× removable on macOS with identical guarantees. [MEAS+SRC]
Per commit, Realm issues per-window msync rounds plus two ordering barriers. Controlled experiments prove: (a) fsync on macOS fully covers mmap-dirtied pages (post-msync fsync residual ≈ 2µs); (b) F_BARRIERFSYNC itself performs the writeout — cost scales with dirt size exactly like fsync; (c) removing the msync rounds while keeping both barriers takes a small commit from 256µs → 57µs, with the identical ordering/durability protocol. On Linux the redundancy is worse than initially thought: msync(MS_SYNC) is NOT a no-op (correcting an earlier claim of mine — that property belongs to MS_ASYNC) — each call is a complete fdatasync-equivalent (vfs_fsync_range: write+wait+journal evaluation+possible device flush) executed per window, serially, before the fsync that would have covered everything anyway.

### 3. The two ordering barriers are the irreducible core of shadow paging — they are NOT redundant, and the correct optimization targets are elsewhere. [SRC+MEAS]
Realm's commit point is an in-place selector flip; strict durability requires ordering data-before-selector (barrier 1) and selector-before-acknowledgement (barrier 2). Removing either without a contract or format change is incorrect — this research explicitly rejects naive "fewer fsyncs" optimization. The legitimate paths to lower cost are: batching (fix #1), redundancy elimination (fix #2), pipelining primitives (sync_file_range on Linux instead of msync), and — only if measurements demand it — the long-term architectural change to append-only checksummed commit records (SQLite WAL's structural trick: 1 sync per strict commit, because the commit record is in the log and torn writes are checksum-detectable rather than ordering-dependent).

### 4. There is a real, narrow, acknowledged correctness bug in encrypted commits. [SRC]
`AESCryptor::write` writes IV metadata then ciphertext with no ordering barrier — the in-code FIXME admits it. If the device reorders and ciphertext reaches media without its IV-table update, the page authenticates against neither HMAC generation after power loss → unrecoverable page. Window is narrow (device-cache reordering during power loss) but real. Fix: per-flush-round barrier between IV batch and ciphertext batch — strictly strengthening, do first. Additionally, encrypted commits fsync the same fd once per window — provably redundant, safely dedupable.

### 5. Platform durability asymmetry is real and undocumented: Realm is accidentally stricter on Linux than on Apple. [SRC+MEAS]
macOS commit path uses F_BARRIERFSYNC — ordering without media flush: no power-loss durability for acknowledged commits (OS-crash durable only). Linux path uses fsync — which on ext4 issues a device flush: power-loss durable (hardware honoring). Meanwhile F_FULLFSYNC — the only true power-loss durability on Apple — costs ~4ms/commit measured (130-200× fsync), which is why neither Realm nor default SQLite uses it on the commit path. SQLite WAL+FULL on macOS matches Realm's actual guarantee at roughly 1/10th the measured cost (24µs vs 256µs small-commit reference). Any durability tiering work must state these per-platform semantics explicitly rather than imply uniform guarantees.

## Numbers to remember (Apple M4 / macOS 27 / APFS — ratios matter, absolutes are hardware-specific)

| fact | value |
|------|-------|
| fsync small-dirt cost | ~17-30µs |
| F_BARRIERFSYNC realistic cost | ~100-180µs with dirt; ~0 idle |
| F_FULLFSYNC cost | ~4ms — the price of power-loss durability on this hardware |
| Realm small-commit sync sequence (as implemented) | ~256µs |
| Same commit, minimal correct protocol (measured) | ~57µs (4.5×) |
| SQLite WAL-style single-sync reference | ~24µs (10.7×) |
| Grouped commit amortized (×10-20) | ~4-13µs effective (20-60×) |
| mmap write vs pwrite CPU cost | 0.6µs vs 3µs per 16KB — mmap write path validated |

## What this research deliberately did NOT conclude

- It does NOT recommend removing the ordering barriers, msync in all contexts, or any ordering semantics — only coverage-redundant operations proven subsumed by later same-commit operations on the same file.
- It does NOT recommend adding a WAL to Realm — CoW already avoids in-place data overwrites; the interesting long-term option is append-only checksummed commit records, gated behind measurement of Tier 1-3 results.
- It does NOT claim LMDB/SQLite are universally faster — LMDB's strict mode on macOS (F_FULLFSYNC ×2 ≈ 8ms) is far stricter and far slower than anything Realm does; comparisons are valid only per durability tier.
- It does not verify closed-source internals (APFS, Windows kernel, Apple Fabric SSD firmware) — those sections are marked [DOC]/[INF] explicitly.

## Gaps and limitations (reported per directive)

- Measurements exist only for macOS ARM64; Android (ext4/F2FS, UFS/eMMC variance), iOS device behavior, Windows, Linux x86/ARM64 need device runs — methodology defined in Artifact 12.
- No physical power-cut testing — validation strategy designed (Artifact 16) but not executed.
- libmdbx, RocksDB, WiredTiger read partially — deep-dive flagged as follow-up where it affects Tier-3 design.
- io_uring assessment: fsync there is forced-async wrapper over identical vfs path — payoff exists only with batching design, not raw speed.

## Bottom line for decision-making

If only one thing is done: **bind the existing async grouped-commit machinery into realm-js (OPT-1)** — largest win, smallest risk, purely additive.
If two: add **the encryption ordering fix (FIX-1)** — correctness before performance.
If a quarter of work exists: **OPT-1 + FIX-1 + OPT-3/4/7 minimal-sync protocol with crash-injection validation**, then measure before considering durability tiers or format changes.
