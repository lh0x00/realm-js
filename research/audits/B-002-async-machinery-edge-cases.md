# B-002 — Async-Commit Machinery Edge-Case Audit — COMPLETE
**Date**: 2025-12-09 · **Revision**: realm-core cccb3ca (v14.14.0, vendor submodule) · **Analyst**: Devin
**Purpose**: pre-binding verification for B-001 (writeAsync exposure). All findings verified by direct source reading.

## Machinery map (verified)

- `Realm::async_begin_transaction` (shared_realm.cpp:915): queues write block; requests write mutex via coordinator if idle. Guards: cannot call from inside completion callback; scheduler must be invocable (run-loop thread).
- `Realm::async_commit_transaction` (:939): `promote_to_async()` + `commit_write(commit_to_disk=false)` — in-memory commit; queues completion callback. Has try/catch rollback-on-early-exception (unlike sync path — contrast P-002-A).
- `run_writes` (:838): `run_limit = 20` commits per write-mutex hold; loop drains write queue; commits batched without disk sync; ends with `end_current_write` → `Transaction::async_complete_writes` → helper thread performs `complete_async_commit` (actual durability) → completion callbacks fire on scheduler thread AFTER sync (strict-compatible — reconfirmed on pinned revision).
- Batching terminators: queue empty · run_limit · barrier requested (allow_grouping=false) · write mutex lost · sync-transaction interleaving.
- `async_cancel_transaction` (:1002): write-block cancellation = true cancel (never runs); **commit cancellation = callback removal only — the commit still executes and becomes durable** ("It is important that we know that there are still commits pending"). JS API must document: commits cannot be un-committed.

## Edge-case matrix

### 1. close() during pending async work — HANDLED, with blocking semantics
`Transaction::prepare_for_close` (transaction.cpp:730) state machine:
| State | close() behavior |
|---|---|
| Idle | clean |
| Requesting | **BLOCKS** waiting for write-lock acquisition (can't cancel wait) — close latency = write-mutex wait |
| HasLock | abandons in-progress write (reset_free_space_tracking), completes pending commits synchronously |
| HasCommits | performs full `complete_async_commit()` inline — **close() forces durability synchronously** |
| Syncing | **BLOCKS** until helper-thread sync completes — close latency includes active fsync |

**Implications for B-001**: (a) correct strict-durability behavior — no commit silently dropped at close; (b) `close()` can block for the duration of disk sync — must document in JS API (esp. for app-teardown paths); (c) close-from-completion-callback re-entrancy needs a test.

### 2. Sync failure in async mode — commits LOST + permanent read-lock leak [important finding]
`complete_async_commit` catches sync failure → error delivered to callbacks (verified P-002-D). But `do_end_read` (transaction.cpp:~813) reveals the deep semantics:
> "if the fsync() failed or we failed to update the top pointer then there's not much we can do and we have to just accept that we're losing those commits"
- Commits in the failed batch are LOST (they were published to in-process readers pre-durability — visibility-before-durability by design) — app must reconcile via error delivery.
- `db->leak_read_lock(*m_oldest_version_not_persisted)` — the read lock is INTENTIONALLY LEAKED for process lifetime because overwriting that version would corrupt the file. **Consequence: one async sync failure = permanent version pinning → file growth pressure for the remainder of the process lifetime.** Not corruption, but a resource leak by design-compromise. Must be documented; apps hitting sync failure should be advised to close+reopen the Realm (which requires care: the leak is per-DB-object — reopening in the same process via a new DB object... verify: leak is on DB object, close releases the DB. If all instances close, leak ends with DB destruction. **Reopen path needs verification test** — folded into B-001 validation).

### 3. Interleaving sync writes with async queue — HANDLED correctly
- `run_writes` early-returns when `is_in_transaction()` (a synchronous write is active) — re-invoked when it ends.
- `Transaction::acquire_write_lock` state machine: sync write requested during async Syncing state BLOCKS until sync completes — correct strictness.
- Sync commit on an instance with pending async commits: `commit_write(commit_to_disk=true)` — the sync commit's durability also covers the queued async commits (they're earlier versions in the same write chain). `Realm::commit_transaction` confirms: "Any previous async commits got flushed along with the sync commit → call_completion_callbacks()". Correct and efficient — callbacks fire after real durability. VERIFIED strict-compatible.
- Reverse hazard: async commit requested while in sync transaction → guarded by `check_can_create_write_transaction` + transaction-state checks. Needs binding-level test.

### 4. Multi-instance same file — coordinated, bounded hold
Each Realm instance has its own Transaction + async queues; write mutex is per-DB interprocess. Instance A's batching holds mutex across ≤20 commits then releases (end_current_write) → instance B can acquire. Bounded but not strictly fair — heavy writeAsync streaming on one instance can delay another instance's writes by up-to-one-batch (documented semantics, acceptable).
### 5. Sync-session interaction — pauses machinery
`run_writes` returns early when `is_synchronizing()` — "Wait for the synchronization complete callback". For sync'd Realms, writeAsync semantics couple to sync upload completion. **Decision for B-001: initial writeAsync exposure should document local-only-verified semantics; sync'd-realm behavior correct-by-deferral but UX undefined — flag in docs, spawn follow-up test task if sync in scope.**

### 6. Exception inside write block — handled
Write-block exception → transaction cancelled, `m_async_exception_handler` invoked if set, else rethrown after end_current_write. Binding must wire the exception handler or replicate semantics.

### 7. Re-entrancy guards — present
Cannot begin/commit from inside completion callbacks (WrongTransactionState thrown) — binding must surface these as JS errors, not crash.

## Constraints imposed on B-001 design (updated acceptance inputs)

1. Promise resolution MUST remain post-durability — chain verified end-to-end on pinned revision: completion callbacks fire after `complete_async_commit` in `run_async_completions`. ✔ strict-compatible
2. `writeAsync` cancellation API can only cancel queued writes, not commits — document as such or omit commit-cancellation from v1.
3. `close()` blocking semantics must be documented.
4. Sync-failure path: promise rejection delivery verified; document commits-lost + close/reopen remediation guidance.
5. Sync-write interleaving is safe — mixed usage permitted; test matrix must cover it.
6. Re-entrancy errors must be JS-level exceptions.
7. Scheduler requirement: `can_invoke()` — RN/Node both have run-loop-like schedulers; verify Hermes/JSC threading.

## Validation tests required (input to B-001 validation checklist)

- [ ] close() in each async state (5 states) — no deadlock, no lost-completion without error
- [ ] sync failure injection in async mode — error delivery, leak behavior, close+reopen recovery
- [ ] interleaving matrix: sync write × async queue × multi-instance
- [ ] cancellation: write-cancel true-cancel vs commit-cancel callback-only verification
- [ ] re-entrancy guards surface as JS errors
- [ ] barrier/commit-grouping behavior: allow_grouping=false produces individual durability round-trips
- [ ] batched ordering: completion callbacks fire in commit order
- [ ] notify_only flows (used for sync-session writes) — verify not exposed/misused in JS API

## Verdict
Machinery is production-quality (consistent with its use in other SDKs), with two caveats requiring documentation (commits-lost-on-sync-failure + close-blocking) and one resource-leak-by-design (read-lock leak on failure). **No blocker for B-001. No core changes required for the binding itself.** B-001 can proceed to implementation when build infrastructure is ready.
