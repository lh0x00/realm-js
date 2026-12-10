# Artifact 2 — Cross-Platform Synchronization Primitive Matrix

Evidence classes: **[SRC]** verified in source (revision pinned) · **[MEAS]** measured on Apple M4/macOS 27/APFS · **[DOC]** documented contract (official docs/spec) · **[INF]** technical inference · **[UNV]** unverified.

## Linux (v6.12, ext4/F2FS/XFS) — verified in source

| Primitive | Kernel path | Scope | Waits? | Device flush? | Notes |
|-----------|-------------|-------|--------|---------------|-------|
| `fsync(fd)` | do_fsync→vfs_fsync(0,LLONG_MAX,datasync=0)→ext4_sync_file | whole file+metadata | yes, write+wait all dirty pages | yes, via journal commit machinery / blkdev_issue_flush if needed | [SRC] fs/sync.c, ext4/fsync.c |
| `fdatasync(fd)` | same, datasync=1 | data + metadata-needed-to-access-data | yes | yes | skips pure-timestamp/atime inode updates [SRC] |
| `msync(MS_SYNC)` | vfs_fsync_range(file, fstart, fend, **datasync=1**) | byte range of file, but journal commit is file-wide | yes | yes (same ext4 path) | **NOT a no-op** — full fdatasync-equivalent per call. MS_ASYNC is the no-op. [SRC] mm/msync.c — corrects earlier misremembering |
| `msync(MS_ASYNC)` | nothing | — | no | no | true no-op since 2.6.19: dirty pages tracked automatically [SRC] |
| `sync_file_range(WRITE)` | __filemap_fdatawrite_range WB_SYNC_NONE | range, writeback kick only | no | no | the correct primitive for pipelining writeback start [SRC] fs/sync.c |
| `sync_file_range(WRITE\|WAIT_BEFORE\|WAIT_AFTER)` | write+wait range | range | yes | NO device flush | fine-grained control, rarely used |
| `O_SYNC`/`O_DSYNC` open flags | per-write: write becomes fdatasync/fsync inline | per write syscall | yes | yes | catastrophic for small-write workloads; not suitable for Realm |
| `io_uring IORING_OP_FSYNC` | io_fsync→vfs_fsync_range — REQ_F_FORCE_ASYNC | file/range | off-caller-thread (io-wq) | yes | same total kernel work — moves blocking off submitter thread, enables batching with other ops [SRC] io_uring/sync.c |
| `syncfs(fd)` | sync_filesystem | whole filesystem | yes | yes | far too broad — never use per-commit |
| `dirty_ratio`/writeback | balance_dirty_pages_throttled | global | can stall writers in write() itself | n/a | background writeback (dirty_writeback_centisecs=500, dirty_expire=3000) means kernel eventually writes back within ~30s even without fsync [SRC] mm/page-writeback.c, vm-sysctl.rst |

**ext4_sync_file anatomy** [SRC ext4/fsync.c]: `file_write_and_wait_range` (covers mmap dirt — same address_space) → `ext4_fc_commit` journal/fast-commit if inode tid advanced → `blkdev_issue_flush` if journal commit didn't carry barrier → errseq error check. Idle repeat calls are cheap: no dirty data, tid unchanged → near no-op. **Cost is driven by intervening dirt and metadata changes (file extension!), not by the call itself.**

**F2FS** [SRC f2fs/file.c]: no journal — fsync writes node pages + roll-forward recovery entries, possibly checkpoint fragments, one device flush (unless NOBARRIER mount). Cheaper metadata path than ext4 for small syncs; `FI_NEED_IPU` in-place-update hint on fdatasync reduces copy-on-write amplification for small dirty counts. Relevant: Pixel/Android default.

**blk-flush merging** [SRC block/blk-flush.c]: REQ_PREFLUSH/FUA decomposition with double-buffered flush queue; "arbitrary merging of different types of PREFLUSH/FUA requests" — concurrent fsyncs system-wide share device flushes, but sequential single-threaded syncs cannot merge (C1: one flush in flight, C2: flush deferred while data executes). So flush coalescing across Realm commits requires either concurrency or batching.

## Darwin/XNU (macOS 27/iOS, xnu-12377) — verified in source where marked

| Primitive | Path | Scope | Waits? | Device cache flush? | Notes |
|-----------|------|-------|--------|--------------------|-------|
| `fsync(fd)` | fsync_common→VNOP_FSYNC(MNT_WAIT) — file-integrity completion | file data+metadata | yes | **NO** — pushes to device, not to media [SRC xnu vfs_syscalls.c] [DOC] | measured 17-30µs/16KB dirt [MEAS] |
| `fdatasync(fd)` | same-ish, data integrity | data | yes | NO | measured 17µs — cheapest real sync [MEAS] |
| `fcntl(fd, F_FULLFSYNC)` | VNOP_IOCTL → fs: fsync + journal flush + **DKIOCSYNCHRONIZE** | file + device cache | yes | **YES — media** | measured ~4ms on M4 internal SSD — 130-200× fsync [MEAS]. XNU comment: "fsync + flush the journal + DKIOCSYNCHRONIZE" [SRC kern_descrip.c] |
| `fcntl(fd, F_BARRIERFSYNC)` | VNOP_IOCTL → fsync-component + device barrier | file + ordering | yes | NO media flush — ordering only | measured ~100-180µs with dirt, includes writeout of dirty pages [MEAS]; **promoted silently to F_FULLFSYNC on filesystems without barrier support (exFAT etc.), sticky per-mount** [SRC kern_descrip.c MNTK_SUPL_USE_FULLSYNC] |
| `msync(MS_SYNC)` | mach_vm_msync(VM_SYNC_SYNCHRONOUS)→vm_object_sync→ubc_msync UBC_PUSHDIRTY\|UBC_SYNC | mapped range | yes — waits UBC pageout through vnode pager | NO | measured 17µs/16KB, 221µs/1MB [MEAS]; does NOT flush device cache; proven coverage-equivalent to fsync for mmap dirt [MEAS] |
| `msync(MS_ASYNC)` | non-blocking variant | range | no | no | useful pipelining primitive on macOS (unlike Linux where it's a no-op) — UNV exact push behavior |
| `F_NOCACHE` | disables UBC caching for fd | file | n/a | n/a | would bypass UBC — not obviously useful for Realm since mmap depends on UBC |
| APFS internal | closed source — apfs.kext not in xnu | — | — | — | APFS is CoW with its own checkpointing; every write allocates new blocks — compounds with Realm CoW (see Artifact 7). **Cannot verify internals — do not invent** |

## Windows — documented contracts only [DOC], no source access

| Primitive | Contract | Notes |
|-----------|----------|-------|
| `FlushFileBuffers` | flushes file data+metadata to storage device; "system flushes disk cache" — interacts with write cache policy; blocks until complete | full file-integrity+device completion equivalent [DOC]; nearest analog of fsync+FUA |
| `FlushViewOfFile` | writes dirty pages of mapped view range to "disk" — i.e., pages leave the modified list for the file; does NOT itself guarantee media persistence — docs direct you to FlushFileBuffers for that | analog of msync writeout without device flush [DOC] |
| `NtFlushBuffersFile(Ex)` | native IRP_MJ_FLUSH_BUFFERS path; Ex variant supports FLUSH_FLAGS_FILE_DATA_ONLY etc. | what FlushFileBuffers wraps [DOC/INF] |
| `NtFlushVirtualMemory` | native mapped-section flush | underlying FlushViewOfFile [INF] |
| FILE_FLAG_WRITE_THROUGH | every write carries write-through semantics (still cached reads) | per-write cost — unsuitable per-commit granularity |
| FILE_FLAG_NO_BUFFERING | bypass cache entirely — incompatible with mmap sharing model | not applicable to Realm architecture |
| Realm's actual path | util/file.cpp: FlushViewOfFile + FlushFileBuffers per MapBase::sync; File::sync = FlushFileBuffers | same structural cost profile as POSIX |

## Key cross-platform equivalences (the matrix that matters for design)

| Guarantee level | Linux | macOS/iOS | Windows |
|-----------------|-------|-----------|---------|
| push dirty data to device, wait completion | fsync/fdatasync | fsync / F_BARRIERFSYNC / msync+barrier | FlushViewOfFile+FlushFileBuffers |
| device-level ordering barrier | REQ_PREFLUSH+REQ_FUA sequencing within fsync machinery [INF: no standalone user primitive] | F_BARRIERFSYNC | FlushFileBuffers (INF — no separate barrier primitive exposed) |
| full media durability (power-loss) | fdatasync+ (flush inside) — ext4 issues device flush | **only F_FULLFSYNC** (~4ms) | FlushFileBuffers (per docs, if hardware honors) |
| pipelining writeback start without waiting | sync_file_range(WRITE) | msync(MS_ASYNC) [INF] | FlushViewOfFile non-blocking portions [INF] |
