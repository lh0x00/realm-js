# Artifact 11 — Comparative Analysis: SQLite, LMDB, and Other Engines

**Framing discipline (per directive): comparisons only at equivalent durability tiers. SQLite WAL+NORMAL is NOT compared against strict Realm commits as an "architectural advantage" — they are different contracts.**

## 1. SQLite WAL — source-verified (sqlite master@2026-12: wal.c, pager.c, os_unix.c)

Commit protocol in WAL mode:
1. Append all dirty pages as frames (24B header + page) to the WAL — append-only, sequential writes; page data written BEFORE frame header within each frame so checksum catches stale tails (walWriteOneFrame).
2. If synchronous=FULL: ONE `sqlite3OsSync` of the WAL file inside walFrames() — with sector-boundary padding logic when POWERSAFE_OVERWRITE is absent (padToSectorBoundary): the last frame is replicated to the next sector boundary and the sync is positioned so the commit record only becomes valid if a full sector made it.
3. Commit marker is IN the log itself (nTruncate != 0 in frame header). Validity proven by cumulative checksums — no device ordering needed beyond the single sync; torn tail frames are simply invalid at recovery.
4. WAL-index (shm) updated after — crash-tolerant because it is rebuildable.

Cost per strict commit: **1 fsync-equivalent**. Contrast with shadow paging's 2 ordering barriers — the difference is structural: append-only commit records + cumulative checksums eliminate the need for write-ordering barriers. The commit point itself is durable-or-not atomically with the data it covers.

synchronous=NORMAL in WAL: zero syncs per commit; durability batching deferred to checkpoint. Checkpoint itself: sync WAL → copy frames into db (bounded by mxSafeFrame per reader marks) → sync db if fully copied (wal.c:2365,2421). Contract: power loss may drop recent commits; never corruption (checksums). wal_autocheckpoint default 1000 pages.

Platform sync primitives (os_unix.c full_fsync): Linux fdatasync; macOS fsync for NORMAL strength, F_FULLFSYNC only when fullfsync requested; HFS+ fdatasync historically broken hence fsync default on Apple. Extra: directory sync only for journal DELETE mode at synchronous=EXTRA. SQLITE_IOCAP_* capability bits adapt behavior (POWERSAFE_OVERWRITE skips padding; batch-atomic-write path exists behind SQLITE_ENABLE_BATCH_ATOMIC_WRITE).

Key transferable techniques:
- cumulative checksums over log frames → ordering-free commit atomicity
- single-sync strict commits
- user-visible durability tiers as a first-class pragma with identical crash-consistency at every tier
- sector-boundary padding as a torn-write mitigation when hardware lacks powersafe-overwrite

## 2. LMDB — source-verified (mdb.master mdb.c) — the architecturally closest engine

Same family as Realm: mmap + copy-on-write B+tree + dual meta pages (selector-equivalent).

Commit protocol (mdb_txn_commit → _mdb_txn_commit):
1. `mdb_page_flush(txn, 0)` — dirty pages gathered and written with **writev()** — vectored, contiguous ranges coalesced, NOT through the mmap in default (non-WRITEMAP) mode. The mmap is read-only for readers; writes go via pwritev-style gathered I/O.
2. `mdb_env_sync0` — one fdatasync (MDB_FDATASYNC) — **sync 1** (skipped with MDB_NOSYNC)
3. `mdb_env_write_meta` — write meta page (commit point) + fdatasync — **sync 2** (relaxed by MDB_NOMETASYNC)

Differences from Realm that matter:
- **writev gathering**: one syscall for many scattered pages vs Realm's mmap writes + msync scans. LMDB pays copy cost (dirty pages in malloc'd memory first) but gets explicit I/O control.
- **fdatasync not fsync**: skips pure-metadata inode flush on Linux.
- **macOS strictness**: MDB_FDATASYNC = fcntl(F_FULLFSYNC) on __APPLE__ (mdb.c:185) — full media durability, ~4ms×2 per commit measured on M4. Far stricter AND far more expensive than Realm's barrier. This is why LMDB ships NOSYNC/NOMETASYNC/MAPASYNC/WRITEMAP knobs.
- **Durability knobs as first-class env flags**: MDB_NOSYNC (no syncs, periodic flush by separate thread), MDB_NOMETASYNC (sync data but not meta every commit — exactly analogous to dropping Realm's barrier 2), MDB_MAPASYNC (msync MS_ASYNC in writemap mode).
- MDB_WRITEMAP mode exists (write through the shared mmap, like Realm) but is not the default — LMDB authors chose explicit-write default for control + writev efficiency.

libmdbx (fork) additionally invests in: fpfsync batching, careful use of fdatasync vs fsync per platform, writeahead for large transactions, MDBX_sync_instance / separate sync threads. Not yet read in detail this pass — flagged as follow-up.

## 3. PostgreSQL / RocksDB / WiredTiger — transferable mechanisms [INF/DOC — not source-read this pass]

- PostgreSQL: WAL with group commit — committer writes+fsyncs WAL once for a queue of committers (walwriter group leader); the batching win Realm already structurally has via async machinery. Also: commit_siblings/commit_delay adaptive batching.
- RocksDB: WAL + memtable; group commit in the write path (single writer thread batching, parallel memtable inserts); manual WAL flush options + `sync` flag per write batch — per-write durability opt-in.
- WiredTiger: log-structured internal checkpointing + journal (WAL) with LSNs and durable-visibility watermarks: "stable timestamp" = durability watermark concept directly applicable to Realm's grouped durability reporting.
- DuckDB: bulk-load oriented — less relevant.
- FoundationDB: not relevant architecturally (distributed).

## 4. Honest apples-to-apples table (strict durability tier, single commit)

| Engine | Sync ops per strict commit | Structural reason | macOS media-durable? |
|--------|---------------------------|-------------------|----------------------|
| SQLite WAL+FULL | 1 fsync | append-only commit record + cumulative checksum | no (unless fullfsync pragma) |
| LMDB strict | 2 fdatasync | shadow paging dual-root | YES (F_FULLFSYNC ×2 — ~8ms!) |
| Realm sync commit | N msync + 2 barriers | shadow paging selector flip, mmap write path | no (barrier = ordering only) |
| Realm theoretically minimal | 2 barriers (or fsync+barrier pairs) | same, redundancy removed | no |

Measured on M4 (small commit): Realm current 256µs · minimal-correct 57µs · WAL-style-reference 24µs · LMDB-strict-reference would be ~8000µs (F_FULLFSYNC ×2) — illustrating that LMDB on macOS answers the durability question at a cost nobody actually pays in production mobile apps (most LMDB deployments relax).

## 5. What Realm should NOT copy

- WAL as a second write stream: Realm's CoW already avoids in-place data overwrites; adding a WAL would double write amplification for no consistency benefit. The valuable idea is not the log itself but **checksummed append-only commit records** (Artifact 14, long-term option C1) — replace in-place selector flip with an append-pointed structure whose validity is checksum-provable, collapsing 2 barriers into 1 sync. This is a file-format-level change — explicitly NOT recommended before exhausting cheaper optimizations.
