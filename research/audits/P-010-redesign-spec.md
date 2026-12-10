# P-010 residual — async commit state-machine recovery redesign spec
**Date**: 2025-12-09 · **Status**: spec — implementation deferred to focused session (risk containment)

## Precise defect characterization (evidence from fault-injection matrix sessions 4-5)
1. destructor-terminate class: FIXED (PATCH 0008 — non-throwing teardown, correctness
   proof: teardown sync is coverage-redundant given commit-time ordering)
2. failure delivery to promise: VERIFIED WORKING in the majority of injection points —
   warm commits reject properly, subsequent commits can succeed, close proceeds
3. residual defect: at specific failure injection points (count=13 in the probe matrix),
   a post-failure scheduling stall: the process deadlocks with all threads idle —
   main thread in kevent, AsyncCommitHelper thread waiting on a condition variable.
   Root mechanism (hypothesis with strong circumstantial evidence): the write-mutex
   hold/release discipline in the failure path differs from the success path —
   run_writes exits without releasing or re-acquiring coordination state, and the
   helper waits for a write-request signal that never again fires.

## Redesign constraints (from engineering requirements + upstream compatibility)
- the async state machine is shared architecture across SDKs — changes must be
  minimal-diff and semantics-preserving for the success path (validated 11/11 suite
  + strict-durability SIGKILL trials must continue to pass)
- failure semantics are already documented: maybe-committed visibility, close+reopen
  reconciliation pattern — the redesign must not weaken documentation honesty

## Redesign sketch (to be validated against source during implementation)
1. introduce explicit write-mutex state tracking in the failure path: when a commit
   fails inside run_writes, the error path must execute the SAME end_current_write /
   mutex-release sequence as the success path, differing only in completion error
   payload. Currently the catch/abort path can exit the loop with the mutex held or
   the scheduler registration cleared.
2. liveness invariant to enforce: after ANY completion delivery (success or failure),
   check_pending_write_requests must run exactly once on the scheduler thread — the
   stall mechanism suggests this is skipped when the failure unwinds through the
   write-block boundary.
3. add a watchdog assertion in debug builds: after failure delivery, the write mutex
   must not remain held by the helper thread beyond the completion round.

## Validation plan (pre-written — implementation is complete only when all pass)
- full fault-injection matrix counts 8-20: every count either rejects-and-continues
  or rejects-and-stalls-free-exit; specifically count=13 must exit cleanly
- writeAsync suite 11/11 unchanged; strict-durability SIGKILL trials unchanged
- crash matrix 12/12 unchanged both protocols (failure paths interact with durability)
- post-failure data consistency: after rejection, close+reopen shows prefix-consistent
  state (no torn versions)

## Effort/risk estimate
medium implementation complexity; HIGH regression risk (hottest correctness path);
must be done in a session with time for full validation, not as a side task.
