# L-002 — changeset computation redundancy audit — verdict
**Date**: 2025-12-09 · **Status**: COMPLETE — redundancy already substantially mitigated in-core; residual sharing not justified

## Architecture findings (source-verified, results_notifier.cpp)
1. **Per-table version tracking already eliminates most redundant re-runs**: each
   notifier tracks versions of all tables involved in its query (including descriptor-
   ordering dependencies); on version advancement, if none of the involved tables
   changed, the query is NOT re-run — only per-object modification checks execute
   over the previous result set. Unchanged-table commits cost O(result-size) cheap
   checks, not O(scan) re-queries.
2. **Cross-notifier sharing does not exist**: two listeners on the identical query
   evaluate independently. Each ResultsNotifier owns a private Query copy and private
   TableView state. There is no query-result cache keyed by (query, version).
3. `get_tableview` optimization exists so the target Results object reuses the
   notifier's evaluation instead of re-running on the consumer thread — evaluation
   is not duplicated between notifier and its own Results.

## Redundancy verdict
- The dominant redundancy class (re-running queries whose inputs didn't change) is
  ALREADY eliminated by version tracking — the hypothetical in the task statement is
  largely pre-mitigated.
- Residual redundancy — N listeners with identical queries re-evaluating N times when
  the table DOES change — is real but structurally hard to share: evaluations must
  happen at each listener's pin/version and results feed independent diff state.
  A shared (query,version)-keyed evaluation cache is theoretically possible but adds
  cross-notifier lifecycle coupling in the hottest correctness-sensitive pipeline —
  complexity/risk not justified without measurement showing listener-duplication
  dominates frame cost in real apps (none exists).
- Fine-grained object notifications vs collection diffs "double processing": object
  notifiers and collection notifiers share the transaction parse pass (per-table change
  info is computed once per notifier-package advance) — no double parse found.

## Acceptance mapping
- redundancy quantified: structurally characterized (above); numeric ratio requires
  multi-listener realistic app workload — folded into Q-005-extension candidates, not
  standalone work. Verdict: rejection of new machinery with evidence; existing
  mitigation documented as the correct layer.
