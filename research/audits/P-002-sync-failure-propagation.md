# P-002 — Sync-Failure Error Propagation Audit — COMPLETE
**Date**: 2025-12-09 · **Revision**: realm-core cccb3ca (v14.14.0), read directly from vendor submodule · **Analyst**: Devin
**Scope**: behavior when writeout/msync/fsync/fcntl/FlushFileBuffers fails mid-commit — sync and async commit paths.

## Execution-path trace (verified in source)

Error primitives DO propagate: `File::sync()`/`File::barrier()` throw `SystemError` on failure (util/file.cpp:1062-1094). On Apple, F_BARRIERFSYNC failure falls back to F_FULLFSYNC; if that also fails → throw.

Commit stack (sync mode — what realm-js `write()` uses):
```
Realm::commit_transaction (object-store/shared_realm.cpp:1059) — NO try/catch
  └─ RealmCoordinator::commit_write (impl/realm_coordinator.cpp:766) — NO try/catch
       └─ Transaction::commit_and_continue_as_read (transaction.cpp:263)
            ├─ db->do_commit(*this) // Throws — *** NOT covered by the try below ***
            │    └─ DB::low_level_commit (db.cpp:2521)
            │         ├─ out.write_group()            — writeout; throws on pwrite/ENOSPC/EIO
            │         ├─ out.sync_according_to_durability()  — msync chain; throws
            │         └─ GroupCommitter::commit (group_writer.cpp:1374)
            │              ├─ write top_ref → flush → sync_all_mappings → barrier   [ordering X]
            │              └─ flip selector → flush → sync → barrier                [ordering Y]
            └─ try { grab_read_lock / end_write / remap } catch { transact_Ready; throw; }
                 — catch covers ONLY post-commit phase, NOT do_commit
```

## FINDING P-002-A — write mutex leaked on commit failure [CRITICAL DEFECT, Source-Verified]

If any failure occurs inside `do_commit` (writeout, msync, barrier):
1. `commit_and_continue_as_read` propagates the exception WITHOUT entering its recovery catch (the try starts after do_commit).
2. `db->end_write_on_correct_thread()` is never called → **interprocess write mutex remains held**.
3. `m_transact_stage` stays `transact_Writing`; `reset_free_space_tracking()` never runs.
4. No catch exists anywhere up the object-store stack (`RealmCoordinator::commit_write`, `Realm::commit_transaction`) → exception reaches JS — good — but the Realm instance is **permanently poisoned**: all future writes block on the never-released write mutex (intra-process: the write-mutex ownership is tied to the committing thread state; future begin_write on same/different thread cannot proceed correctly).
5. Even closing the Realm is compromised — close paths assume orderly transaction state.

**Impact**: ENOSPC/EIO (disk-full is a REAL mobile scenario — not exotic) turns a recoverable situation into an unrecoverable poisoned instance requiring process restart, with no documented contract telling the app that this is necessary. Severity: defect class "robustness/correctness-of-failure-semantics". Frequency: rare but real.

**Direction for fix (spawned P-008)**: wrap `do_commit` call in try/catch within `commit_and_continue_as_read` + `Transaction::commit`: on exception → best-effort state recovery (`reset_free_space_tracking`, `end_write_on_correct_thread`, stage reset) → rethrow. Post-failure the instance can then close cleanly or continue (free-space tracking reconstructs from committed versions). Needs careful validation: retry-continuation semantics after mid-writeout failure must be proven correct by fault-injection tests, or explicitly scoped to "recover-enough-to-close-cleanly".

## FINDING P-002-B — ambiguous durability zone after selector flip [semantic gap, documented]

`GroupCommitter::commit`: failure during the SECOND sync round (after selector bit flipped in the mmap'ed header page) leaves durability ambiguous: msync/sync failure does NOT prove the selector page won't reach disk — kernel writeback may still flush it later. Consequences:
- Atomicity per se is NOT violated (commit never acknowledged, so either outcome is legal).
- But: file may contain durable version N while the process believes the commit failed → app-level expectation "exception = not committed" is violated; duplicate-writing retries produce duplicates. Combined with P-002-A the instance is poisoned anyway, so this is mostly a documentation/restart-semantics issue: after ANY commit exception, the app cannot distinguish "definitely not committed" from "maybe committed".
**Direction**: document semantics explicitly in writeAsync/commit docs (B-001 scope) + include in P-008 design: post-recovery the only safe contract is "ambiguous — reconcile at app level or treat file as authoritative".

## FINDING P-002-C — ENOSPC file-tail garbage accumulation [space amplification, minor]

writeout writes new version's arrays at file tail BEFORE any sync. ENOSPC mid-writeout → garbage tail region never referenced by any committed version. Since the version never publishes, free-space tracking never accounts for it; file has physically grown. Repeated fail-retry cycles (if they were possible — currently blocked by P-002-A) would keep extending the tail. Even single-shot: file size grows by up to commit-size with unreachable data until a later successful commit or compaction absorbs/truncates it. Note `compact()` is the only reclamation — no tail-truncation-on-failure logic exists.
**Direction**: evaluate tail-truncation (ftruncate back to last-committed logical size) as part of P-008 recovery path — must verify safety against concurrent readers' mappings (tail region beyond their version's logical size is not referenced — truncation safe, but needs cross-platform validation; Windows truncation semantics with open mappings differs).

## FINDING P-002-D — async path is substantially better designed [verified]

`Transaction::complete_async_commit` (transaction.cpp:670) catches ALL sync-to-disk failures: stores `m_commit_exception`, sets `m_async_commit_has_failed`, delivers error to pending completion callbacks via `get_commit_exception()` (shared_realm.cpp:773). The helper-thread machinery never strands the write mutex silently.
Residual concerns for B-001/B-002 scope:
- Post-failure continuation semantics unaudited: `m_async_commit_has_failed` persists — do subsequent async commits still attempt? Are intermediate not-yet-durable versions (published to readers pre-durability) permanently in limbo? → folded into B-002 audit scope.
- Async failure semantics are inherently visibility-before-durability — documented trade-off, consistent with design.

## Failure-mode matrix (summary)

| Failure point | On-disk outcome | Process-state outcome | Atomicity | Recoverable today? |
|---|---|---|---|---|
| writeout pwrite/ENOSPC | old version intact + tail garbage | mutex leaked, poisoned | ✔ preserved | **NO — defect** |
| msync in sync_according | old version durable, new data maybe-durable but unreferenced | mutex leaked, poisoned | ✔ preserved | **NO — defect** |
| barrier 1 (pre-flip) | old version durable | mutex leaked, poisoned | ✔ preserved | **NO — defect** |
| barrier 2 (post-flip) | AMBIGUOUS (P-002-B) | mutex leaked, poisoned | ✔ preserved (never acked) | **NO — defect** |
| grab_read_lock/remap post-commit | committed on disk | catch resets stage; mutex state depends on exact throw point — partially handled | ✔ | partial |
| async complete_async_commit | same matrix | exception captured+delivered, machinery clean | ✔ | YES (by design) |

## Spawned work

- **P-008** (correctness fix, P1): recover-or-clean-close semantics for sync commit failure — implement try/catch state recovery in commit paths + tail-truncation evaluation + fault-injection validation proving post-failure close/reopen cleanliness. Added to canonical backlog.
- B-002 scope extended: post-async-failure continuation semantics.

## Verification notes
- All findings verified by direct source reading of the pinned vendor submodule copy (not /tmp clone) — file:line references valid for cccb3ca.
- No dynamic fault-injection performed yet (requires Q-003 harness) — findings are static-analysis-verified; the write-mutex-leak path is structurally certain (no catch can run).
