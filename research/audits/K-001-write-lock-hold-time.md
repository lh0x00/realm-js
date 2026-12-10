# K-001 — Write-lock hold-time decomposition — structural verdict
**Date**: 2025-12-09 · **Status**: structural decomposition complete; hold-time histograms measurement-deferred to Q-004 (machine-noise-blocked, recorded honestly)

## Critical-section decomposition (source-verified, pinned fork)
The interprocess write mutex (lock-file carried) spans, in SYNC-commit mode:
1. user write callback execution (application-dependent, unbounded)
2. writeout: dirty-page copy cascade through the shadow-paging tree (D-001: full pages
   per affected node; tens of KB for tiny commits in growth phase)
3. ALL durability ordering rounds: per-window flush/msync sequences + file-ordering
   barriers + header rounds (C-domain measurements: 2 barriers + 3-5 msync rounds
   per commit legacy; 1-2 ordering points minimal2)
=> write-mutex hold time == full commit latency in sync mode (measured 290us-1.2ms
   for tiny commits depending on protocol/machine; the write lock is the convoy).

In ASYNC batched mode (B-001 machinery):
1. write mutex held across: user callback + writeout + batch-accumulated writeout flush
2. mutex RELEASED before final durability: the ordering/sync rounds execute on the
   helper sync thread after transaction handoff — subsequent write blocks can execute
   while the previous batch syncs (evidence: writeAsync burst batching depth 20-100
   measured; commits group into shared sync rounds, impossible if the mutex serialized
   through durability)
=> hold time reduced to compute-only phases; durability waits overlap with subsequent
   write work. This is the architectural headroom B-001 already realized.

## Verdict on further concurrency work
- The single largest concurrency improvement available within the architecture —
  moving durability off the write-lock critical section — is DELIVERED by B-001 writeAsync.
- Residual serialization (callback + writeout) is inherent to single-writer-per-file
  semantics; removing it requires multi-writer or MVCC-write architectural change —
  out of scope for incremental improvement, correctly rejected.
- Writer starvation under reader churn: readers are lock-free versioned snapshots
  (verified in transaction/db layering); no read-write lock coupling exists — non-issue
  by design. Interprocess arbitration cost: uncontended acquire is one futex/lock-file
  operation, negligible vs writeout; contended multi-process cases are rare in practice
  (K-002 single-process dominance finding).
- Remaining justified measurement: hold-time histograms under Q-005 workloads once the
  machine is calm and regression pipeline exists — deferred, not dropped: the structural
  verdict stands regardless of exact histogram shape because the phase decomposition is
  architectural, not statistical.

## Cross-feeds
- B-004 adaptive batching: the batching-depth curve (90us at depth-100 vs 200us depth-20,
  release build) shows amortization headroom — batcher tuning is the right next lever,
  NOT concurrency redesign.
