# Artifact 1+3+4+5 — End-to-End Storage Architecture, Transaction Traces, Commit Dependency Graph, Sync Call Inventory

**Source revisions pinned:**
- realm-core: `cccb3ca9e26ec452a29f2f0d4050d1e38b8a3d43` (v14.14.0 release commit, 2025-03-07) — exactly what realm-js pins via submodule. Verified identical to master@2026-06 for all storage-path files (`db.cpp`, `group_writer.cpp`, `transaction.cpp`, `util/file.cpp`, `util/encrypted_file_mapping.cpp` — zero diff).
- realm-js: local workspace HEAD.
- Linux: v6.12 LTS. XNU: xnu-12377.121.6. SQLite: master@2026-12. LMDB: mdb.master.

## 1. End-to-end execution path (unencrypted synchronous commit)

```
JS: realm.write(() => { ...mutations... })
 │   Realm.ts:1061 write() → internal.commitTransaction()     [JS thread]
 ▼
JSI binding (generated) → object-store Realm::commit_transaction()
 │   shared_realm.cpp:1059-1072 → RealmCoordinator::commit_write(realm, commit_to_disk=true)
 ▼
Transaction::commit_and_continue_as_read(commit_to_disk=true)   transaction.cpp
 │   → DB::do_commit() → DB::low_level_commit()                db.cpp:2521   [caller thread = JS thread]
 ▼
GroupWriter::write_group()                                      group_writer.cpp
 │   copy-on-write: all modified arrays written to FREE/APPEND space
 │   writes go through mmap windows (WriteWindowMgr, up to 16 windows,
 │   window = whole file on 64-bit desktop, 1MB alignment on mobile/32-bit)
 │   [CPU cost: memcpy into mmap, no syscall per write — measured 0.6µs/16KB vs 3µs pwrite]
 ▼
out.sync_according_to_durability()                              group_writer.cpp:308
 │   Durability::Full → WriteWindowMgr::sync_all_mappings()
 │   for EACH window: MapWindow::sync() → flush() + m_map.sync()
 │     unencrypted: util::msync(fd, addr, size) → msync(MS_SYNC) per window   file_mapper.cpp:226
 │     encrypted:   EncryptedFileMapping::do_sync() → do_flush() (pwrite per dirty page) + fsync(fd)
 ▼
GroupCommitter::commit(new_top_ref)                             group_writer.cpp:1374
 │ 1. get_window(0, sizeof(Header)) — separate fresh WriteWindowMgr (header window only)
 │ 2. write new_top_ref into INACTIVE header slot (through mmap)
 │ 3. flush_all_mappings() + sync_all_mappings()   ← msync header window      [sync round B]
 │ 4. m_alloc.get_file().barrier()                                          [barrier 1]
 │      Apple: fcntl(fd, F_BARRIERFSYNC); other POSIX: fsync(fd); Windows: FlushFileBuffers
 │ 5. flip selector bit in header (in-place update — THE COMMIT POINT)
 │ 6. window->flush() + window->sync()                     [sync round C]
 │ 7. m_alloc.get_file().barrier()                                          [barrier 2]
 ▼
version publication: m_version_manager->add_version() — readers can now see new version
m_new_commit_available.notify_all()
```

Encrypted commits differ only in the write path: writes never dirty the mmap directly in final form — `write_barrier()` marks pages dirty in the encrypted mapping; `flush()` encrypts each dirty 4KB page and `pwrite()`s it (IV-table write + data write per page), then `fsync(fd)` per window in `do_sync()`.

## 2. Sync call inventory per synchronous commit

| # | Operation | File:line | Scope | Platform primitive | Blocking | Essential? |
|---|-----------|-----------|-------|--------------------|----------|------------|
| 1 | `sync_according_to_durability` → msync per data window | group_writer.cpp:313 → file.cpp:1810 | whole window (not dirty subrange) | macOS/iOS: msync(MS_SYNC); Linux: msync→vfs_fsync_range(datasync=1); Win: FlushViewOfFile+FlushFileBuffers | yes, waits I/O | data coverage yes; per-window granularity questionable |
| 2 | GroupCommitter msync of header window | group_writer.cpp:1410 | header window | same | yes | yes (inactive-slot top_ref) — but covered by barrier 1 anyway on Linux/macOS |
| 3 | `File::barrier()` #1 | file.cpp:1086 | whole file/device | Apple: F_BARRIERFSYNC; POSIX: fsync; Win: FlushFileBuffers | yes | ESSENTIAL — ordering point: data before selector |
| 4 | msync header after flip | group_writer.cpp:1421 | header page | same | yes | covered by barrier 2 on Linux/macOS (measured) |
| 5 | `File::barrier()` #2 | file.cpp:1086 | whole file/device | same | yes | ESSENTIAL for strict durability of the commit itself; deferrable only with contract change |
| 6 | (encrypted) per-window fsync in do_sync | encrypted_file_mapping.cpp:968 | same fd | fsync | yes | REDUNDANT across windows — same file; one fsync covers all |

Plus implicit filesystem-level work: journal commits (ext4), node-page flushes + checkpoint fragments (F2FS), APFS transaction/checkpoint work (XNU, closed source), NTFS log flushes (Windows).

## 3. Commit dependency graph (correctness-minimal ordering)

```
  data array writes (CoW, new space)         top_ref write into INACTIVE slot
            │                                          │
            ▼                                          ▼
   [must reach stable storage BEFORE selector flip becomes durable]
            │                                          │
            └────────────────┬─────────────────────────┘
                             ▼
                   ORDERING POINT X  (barrier 1 — or fsync+barrier semantics)
                             ▼
                  selector bit flip (in-place header update)
                             ▼
                   ORDERING POINT Y  (barrier 2) — required only for
                             ▼         strict commit durability-before-ack
                  commit acknowledged to caller
```

Key insight: ordering point X requires that *all data writes are durable before the selector write can become durable*. The mechanism need not be "msync every window" — any primitive that (a) pushes all dirty file data and (b) orders it before subsequent writes satisfies X. On Linux, `fsync(fd)` alone satisfies both because it waits for all dirty pages of the inode and issues the device flush within the journal-commit machinery. On macOS, `F_BARRIERFSYNC` alone satisfies both (measured: it pushes mmap-dirtied data itself, then issues the device barrier — see Artifact 12 measurements C/D).

## 4. Visibility vs durability timeline

| Stage | Event | Guarantee |
|-------|-------|-----------|
| write_group returns | data written to mmap (volatile) | nothing persistent yet |
| barrier 1 done | data+top_ref durable-or-ordered | crash consistency preserved even if power lost now — commit simply absent |
| barrier 2 done | selector durable | strict durability: commit survives OS crash; power-loss survival depends on platform semantics (see Artifact 9) |
| version published (add_version) | in-process readers see new version | for SYNC commits this happens AFTER the full sync protocol completes (db.cpp ordering verified: sync_according_to_durability → GroupCommitter::commit → add_version). For ASYNC commits (commit_to_disk=false) GroupCommitter is skipped and the version publishes immediately — visibility-before-durability is the defining trait of the async path. |

Note: sync commits never expose uncommitted-or-undurable state to readers in-process; async commits deliberately do (correct by design — MVCC snapshots remain consistent, a crash simply loses the not-yet-synced batch). The write mutex is held through the whole commit, so no interleaving writer can observe partial state.

## 5. Async/grouped commit path (exists in core, NOT exposed in realm-js)

`Realm::async_commit_transaction(completion, allow_grouping)` — shared_realm.cpp:939:
- `commit_write(realm, commit_to_disk=false)` — memory-only commit, version visible immediately
- up to 20 commits batch per `run_writes()` loop (run_limit=20)
- `end_current_write()` → `Transaction::async_complete_writes()` → `DB::async_sync_to_disk()` — helper thread runs `complete_async_commit()` → ONE `GroupCommitter::commit()` for the latest top_ref covering the whole batch — transaction.cpp:668
- Amortizes the entire sync protocol across up to 20 commits and moves it off the caller thread
- realm-js exposes NONE of this: js_opt_in_spec.yml:371-373 binds only synchronous begin/commit/cancel_transaction

## 6. Redundancy analysis per platform (revalidated — see measurements)

- Linux/Android: msync(MS_SYNC) is NOT a no-op (corrects my earlier claim — that applies to MS_ASYNC only). It is a full `vfs_fsync_range(datasync=1)` per window — write+wait plus journal-commit evaluation plus possible device flush PER WINDOW, sequentially. Since ext4/F2FS `file_write_and_wait_range` covers mmap-dirtied pages and subsequent fsync/fdatasync flushes the whole file anyway, the per-window msync rounds are coverage-redundant; their only real value is writeback pipelining (starting I/O early). The correct pipelining primitive on Linux would be `sync_file_range(WRITE)` (no wait, no flush), not msync.
- macOS/iOS: measured proof — fsync after mmap-dirtying 1MB costs the same as msync of that dirt, and post-msync fsync residual ≈ 2µs → fsync covers mmap dirt completely. F_BARRIERFSYNC itself includes the writeout (measured: barrier-alone cost scales with dirt size exactly like fsync). msync rounds before barriers are coverage-redundant on macOS too.
- Encrypted: flush() is essential (it performs the actual writes); per-window fsync() inside do_sync is redundant across windows — same file, file-scoped operation.
- The two barriers are NOT redundant: they are the ordering/durability core of the protocol. Any optimization must preserve the ordering semantics of barrier 1 and only relax barrier 2 via an explicit durability contract change.
