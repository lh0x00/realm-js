# Artifact 6+7+8 — Memory-Mapping Analysis, Filesystem Behavior Matrix, Storage Device Behavior

## 1. Memory-mapped I/O analysis (artifact 6)

Realm's mmap architecture — verified properties:
- Single shared mapping architecture: readers map the file (whole or large windows, read-only snapshots by version), writers write through MAP_SHARED windows. Write cost measured: memcpy into warm mmap 0.6µs/16KB vs pwrite 3µs — mmap write path is 5× cheaper CPU-side; no per-write syscall. [MEAS]
- Window management: WriteWindowMgr — max 16 cached windows, 1MB alignment on mobile/32-bit, whole-file sizing on 64-bit desktop (group_writer.cpp:210-229). Eviction flush in LRU order. **msync scope is whole-window regardless of dirty extent** — window granularity, not dirty granularity.
- Page size interactions: host page 16KB on Apple Silicon; Linux/Android typically 4KB (some ARM64 kernels 16/64KB); Realm encryption page fixed 4096 — alignment fine on 4KB multiples but note 16KB host pages mean each msync round covers ≥16KB granules in UBC/VM regardless.
- Truncation/SIGBUS hazard: mmap beyond EOF + file truncation = SIGBUS on access. Realm handles by controlling file growth internally (never truncates live regions); compaction rewrites to new file. [INF from design; not exploit-tested]
- Demand paging cost: readers take minor faults on first touch — page-in from page cache cheap; cold cache major faults dominate query latency but out of scope of persistence cost.
- TLB/mapping churn: 16 window cap + LRU eviction on mobile (1MB windows) means large scattered commits can thrash mappings: each eviction does flush+unmap+map — measured unmap cost not measured this pass [gap].

mmap vs alternatives for Realm's write path:
- buffered pwritev gathering (LMDB-style): explicit control, vectored I/O, no msync needed — but doubles memory (dirty copy in malloc + page cache copy) and loses the zero-copy read/write sharing Realm exploits.
- hybrid: keep mmap for data arrays but use explicit pwrite for the header/commit-critical writes — small surface, precise control. Worth evaluating [INF].
- io_uring (Android/Linux): fsync is forced-async anyway (io_uring/sync.c REQ_F_FORCE_ASYNC) — benefit is caller-thread offload + batching, not cheaper kernel work. Interesting only combined with batching redesign.

## 2. Filesystem behavior matrix (artifact 7)

| FS | Relevant traits for Realm | Evidence |
|----|---------------------------|----------|
| APFS | CoW filesystem: every write allocates new blocks — **compounds with Realm CoW**: logical 16KB rewrite → new fs blocks even for rewrite-in-place files; metadata write amplification hidden inside fs. Snapshots/clones cheap. Closed source — internals unverifiable. File growth cost unknown-ish [INF]; fragmentation over long app lifetimes plausible — compaction recommended occasionally anyway. fsync does NOT flush device cache; only F_FULLFSYNC does. | [DOC/INF + MEAS primitive costs] |
| ext4 | metadata journal; ordered mode default — data before metadata write ordering already enforced at fs level, which is *why* plain fsync is a strong ordering primitive here. File extension = journal commit (i_size/extent tree). Delayed allocation: writes buffer up to seconds — first fsync after extension pays allocation+journal cost. **Preallocating file growth (fallocate) converts per-commit extension metadata into one-time cost — high-value optimization candidate on Android.** fast commit (5.10+) reduces small-fsync journal cost. | [SRC ext4/fsync.c + INF] |
| F2FS | log-structured, node+data separation, roll-forward recovery per-inode; fsync writes node pages + possibly checkpoint bits; no journal commit needed for data-only fsyncs — cheaper steady-state small syncs than ext4; IPU hint on fdatasync reduces CoW for small dirt; strict fsync mode adds ordering atomics. Default on Pixel devices. | [SRC f2fs/file.c] |
| XFS | extent-based, async metadata logging, delayed allocation; fsync forces log write + flush; similar profile to ext4. | [partial SRC read] |
| btrfs | full CoW fs — double CoW amplification with Realm CoW similar to APFS concern; checksummed everything (torn writes self-healing-ish); fsync via log tree — can be expensive; rare on mobile. | [INF/DOC] |
| NTFS | journaling metadata ($LogFile), write-through metadata design; lazy writer for data; FlushFileBuffers forces both. Fragmentation-prone with incremental file growth — preallocation valuable. | [DOC] |
| exFAT | no journal — F_BARRIERFSYNC unsupported → **promoted to F_FULLFSYNC silently and stickily** (xnu kern_descrip.c MNTK_SUPL_USE_FULLSYNC) — Realm on exFAT SD cards suddenly pays 4ms-class syncs. Edge case worth documenting. | [SRC xnu] |

Hidden sync-cost drivers identified: (a) file extension metadata (ext4/xfs journal, NTFS allocation) — mitigable by preallocation; (b) fs-level CoW doubling (APFS/btrfs) — not directly controllable, argues against additional write amplification at Realm level; (c) directory fsync needed only for file creation/rename — Realm creates aux files once at open, not per commit — fine as-is.

## 3. Block layer and device behavior (artifact 8)

Linux block layer [SRC blk-flush.c]: flush requests are double-buffered and merged across concurrent submitters system-wide (C1/C2/C3 rules). **Implication: concurrency or batching is required to amortize device flushes — serialized single-thread fsync-per-commit pays one flush apiece.** REQ_FUA exists (write-and-flush fused in one command) — filesystems rarely use it for file data; journal commits sometimes do. UFS/eMMC on Android: volatile write caches exist on eMMC 5.x+ and all UFS; flush latency on mobile flash is highly variable (garbage collection, SLC cache exhaustion) — p99 flush latency spikes of tens of ms occur on sustained writes [INF/DOC — not measured this pass].

NVMe: Flush command is namespace-wide — no subrange flush; FUA fuses write+persist. Queue depth is high so flush latency dominates small-commit cost: every strict commit serializes on a device roundtrip of 50µs-4ms depending on platform primitive used [MEAS macOS; INF general]. Power-loss protection: enterprise NVMe has capacitors making volatile cache effectively persistent — consumer/phone storage does NOT, but mobile flash controllers are optimized for fast flush. Apple Fabric SSD behavior: undocumented — measured F_FULLFSYNC ~4ms suggests real media roundtrip. **Devices may lie about cache flushing (historically documented in literature) — no mitigation at application level; note and move on.**

Write amplification stack (compounding!): Realm CoW rewrite × FS CoW or journal duplication × FTL garbage collection × SLC-cache flushing. Small-commit workloads on mobile can show WAF of 5-20× logical writes [INF]. Reducing sync count and commit fragmentation is also an endurance optimization, not just latency.

Energy: every flush forces the storage controller out of idle power states — frequent small syncs measurably cost battery on mobile [INF/DOC]. Batching is doubly beneficial.

## 4. Memory ordering vs storage ordering (section 9 resolution)

CPU memory ordering (atomics, fences) governs visibility between cores/threads in RAM. Realm uses atomics/fences for lock-free reader coordination (SharedInfo version list) — necessary and correct for memory visibility. **None of it has any effect on persistence**: the storage stack below page cache knows nothing of CPU ordering. The only correct persistence-ordering primitives are filesystem sync operations and device barriers/flushes. ARM64 weakness (memory ordering) affects Realm's lock-free paths correctness-wise but is orthogonal to durability. Persistent-memory primitives (CLWB/CLFLUSHOPT/DAX/PMDK) are irrelevant to Realm's file-based architecture today. [DOC/INF — statement of architectural scope]
