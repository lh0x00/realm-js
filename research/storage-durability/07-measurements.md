# Artifact 12+13 — Profiling Methodology, Measured Baseline, Verified Bottlenecks

## Test environment (single platform — others reported as limitations)

- Apple M4, 16GB RAM, macOS 27.0.1, APFS (internal NVMe-class SSD, "Apple Fabric" protocol), system page size **16384 bytes**
- Custom microbenchmarks: `syncbench.c`, `syncbench2.c` (in /tmp/db-analysis/bench/, sources preserved in this repo under research/storage-durability/bench/)
- Method: 200 timed iterations + 20 warmup per test; percentiles over sync-portion latency; single thread; warm page cache; one file per test
- **Limitations: no device-level flush counting (requires root/DTrace); no iOS/Android/Windows/Linux measurements; single-threaded microbenchmarks don't capture queueing under concurrent load; absolute numbers are hardware-specific — treat RATIOS as the evidence, not absolute µs**

## Raw primitive costs [MEAS]

| Operation | p50 | p95 | p99 | Notes |
|-----------|-----|-----|-----|-------|
| fsync after 16KB pwrite | 30µs | 39µs | 107µs | file-integrity completion |
| fdatasync after 16KB pwrite | 17µs | 30µs | 36µs | cheapest real sync on macOS |
| F_BARRIERFSYNC after 16KB pwrite | 178µs | 346µs | 422µs | ~6-10× fsync |
| **F_FULLFSYNC after 16KB pwrite** | **3958µs** | **5985µs** | **8029µs** | **~130-200× fsync — the true power-loss durability cost** |
| fsync / barrier / fullsync with NO dirty data | ~0-1µs | | | kernel skips/coalesces — idle redundancy is free; dirt is what costs |
| msync(MS_SYNC) 16KB mmap dirt | 17µs | 18µs | 23µs | |
| msync(MS_SYNC) 1MB mmap dirt | 226µs | 293µs | 306µs | scales with dirty bytes |
| memcpy 16KB into warm mmap | 0.6µs | | | write-side cost |
| pwrite 16KB | 3µs | | | mmap writes are ~5× cheaper CPU-side — validates Realm's mmap design for the write path |

## Verification experiments (hypothesis-driven)

**H1: "fsync covers mmap-dirtied pages on macOS" — CONFIRMED [MEAS]**
- mmap-dirty 1MB then fsync only: 255µs ≈ msync-cost of same dirt (221µs)
- after msync, subsequent fsync residual: 2µs → fsync rewrites nothing; coverage is complete either way

**H2: "F_BARRIERFSYNC itself writes out mmap-dirtied data" — CONFIRMED [MEAS]**
- barrier alone after 1MB mmap dirt: 271µs — scales with dirt exactly like fsync writeout
- second immediate barrier with no new dirt: 1µs → first barrier already flushed everything
- **definitive residual test** (verify_barrier_coverage.c): 1MB mmap dirt → F_BARRIERFSYNC alone (344µs) → subsequent fsync residual p50 = **0µs** — nothing remains dirty; the barrier performs complete writeout of mmap-dirtied pages with no msync involvement
- consistent with XNU comment "fsync + barrier" (kern_descrip.c:3972)
- consequence: the msync rounds before barriers in Realm's commit are coverage-redundant on macOS — measured proof, not inference

**H3: commit-pattern comparison [MEAS]** — simulated small commit (16KB data in one window + header flip):

| Protocol | p50 | p95 | vs current |
|----------|-----|-----|-----------|
| E1: current Realm-style (msync whole window + barrier + flip + msync + barrier) | 256µs | 497µs | 1× |
| E2: minimal correct (fsync + barrier + flip + fsync + barrier), no msync rounds | 57µs | 152µs | **4.5× faster, same ordering guarantees** |
| E3: 2× plain fsync (no device barrier — ordering UNSAFE, reference floor) | 34µs | 37µs | unsafe — not a candidate, shows barrier cost ≈ 20µs/commit |
| WAL-style reference (append frames + 1 fsync, SQLite pattern) | 24µs | 28µs | different architecture — reference only |
| Grouped ×10 (1 sync round amortized over 10 commits) | ~4µs amortized | | **64× — the biggest win available, and it already exists in core** |

Larger commit (2 windows × 16KB): Realm-style 263µs vs WAL-style 24µs — **11× gap** on identical hardware, same logical work.

## Verified bottlenecks, root-caused

1. **Window-granularity msync rounds are the dominant controllable cost** in Realm's commit on macOS: they scan/write whole windows regardless of dirty extent, sequentially, per window — measured elimination yields 4.5× (E1→E2) with identical durability semantics. [MEAS on macOS; SRC-confirmed coverage redundancy on Linux]
2. **On Linux/Android, msync(MS_SYNC) is far more expensive than it looks**: each one is a full fdatasync-equivalent (vfs_fsync_range) — write+wait+journal-commit-evaluation+potential device flush PER WINDOW SEQUENTIALLY. N windows + 2 barriers ≈ N+2 journal/flush rounds. [SRC mm/msync.c, ext4/fsync.c]
3. **Encrypted commits multiply fsyncs**: per-window fsync inside EncryptedFileMapping::do_sync on the same fd. [SRC]
4. **The two barriers are the irreducible core** of strict-durability shadow paging — cost ≈ 2×barrier − 1×fsync ≈ 20-160µs/commit on macOS depending on dirt. Removable only by contract change (grouped/deferred durability) or architecture change (append-only commit records). [MEAS+INF]
5. **F_FULLFSYNC is not on Realm's commit path** — Realm on macOS/iOS does NOT guarantee power-loss durability, only ordering. Neither does default SQLite. Achieving it costs ~4ms/commit on this hardware — which is why everything mobile avoids it. [MEAS+SRC]
6. **Synchronous commit executes entirely on the JS thread in realm-js** — every µs above blocks the event loop. Core's async machinery (batch of ≤20 commits per sync round, helper thread) exists but is unbound in the JSI layer. [SRC]

## Profiling methodology for follow-up work (per platform)

- macOS/iOS: `os_signpost` instrumentation in binding; Instruments System Trace + File Activity; xctrace export for CI regression. Key metric: sync-sequence latency per commit + commits/sec + JS event-loop delay.
- Linux/Android: bpftrace one-liners to count vfs_fsync_range/blkdev_issue_flush per commit; `blktrace` for flush merging verification; Perfetto on Android. **Distinguish sync syscall count from physical flush count — blk-flush merging means N syscalls ≠ N flushes when concurrent.**
- Windows: ETW (Microsoft-Windows-Kernel-FileIO + DiskIO), WPA analysis.
- Metrics matrix: per-commit sync ops, bytes dirtied vs written, p50/p95/p99/p99.9 commit latency, JS thread blocking time, energy (powermetrics), file growth rate.
