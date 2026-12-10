# P-010 — async sync-failure robustness — CLOSED
**Date**: 2025-12-09 · **Status**: CLOSED — root cause found by tracing, fix validated, all suites green

## Resolution summary
PATCH 0012 fixes the post-failure scheduling stall. The full causal chain, confirmed
by env-gated state-machine tracing (REALM_TRACE_ASYNC):

1. injected sync failure inside `commit_write` (called from `async_commit_transaction`)
   throws after the transaction already ended
2. the catch path ran `end_current_write(false)` **mid-loop**, releasing the write mutex
3. the TS-layer containment rejected the promise inside the write block; promise
   continuations drain as microtasks when the write block's outermost JS frame exits —
   while the native `run_writes` frame is still active
4. the continuation's follow-up `writeAsync` enqueues; the gate in
   `async_begin_transaction` sees `m_is_running_async_writes` and skips the mutex
   request — correctly assuming the active loop will process the write
5. the loop's next iteration finds `holds_write_mutex()` false and **silently returns** —
   the enqueued write is orphaned forever; all threads go idle; deadlock

## Fix
Inside `run_writes`, only the loop-end `end_current_write()` may release the mutex
(diff: condition the catch-path release on `!m_is_running_async_writes`). Failure paths
now execute the same mutex-discipline sequence as success paths — spec invariant 1.
The existing completion chain (run_async_completions → check_pending_write_requests)
then provides spec invariant 2 unchanged.

## Validation evidence (all on release build)
- fault-injection matrix counts 8-20: **13/13 PASS, zero timeouts** — count=13 (the
  original wedge case) now rejects-then-continues; count=18/20 reject the correct write
- post-failure consistency: PASS all counts — file opens cleanly, no torn values,
  no duplicates. Note: logical-order gaps are correct behavior (a write whose commit
  fails before registering leaves no version; versions are cumulative and
  prefix-consistent by construction)
- writeAsync suite 11/11 unchanged
- regression matrix 7/7 green (439 unit, plainValues 10/10, crash matrices, scenarios)
- strict-durability semantics unchanged: the fix touches only the failure-path
  mutex release timing, not the durability round itself

## Semantic note
After a transient storage failure, subsequent writes now correctly either succeed or
reject — matching the documented contract. For persistent failures (real disk-full),
subsequent commits reject with the storage error. The documentation guidance
(close+reopen after storage errors) remains correct conservative advice since core
cannot guarantee the failed batch's durability state.

## Instrumentation retained
REALM_TRACE_ASYNC=1 tracing in transaction.cpp/shared_realm.cpp/db.cpp — env-gated,
zero cost when disabled, valuable for future async-machinery diagnosis.
