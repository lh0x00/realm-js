# D-004 — compaction automation heuristics — verdict
**Date**: 2025-12-09 · **Status**: COMPLETE — automation REJECTED with evidence; documented guidance outcome

## Evidence inputs
1. D-002 verdict: no fragmentation defect exists — freelist reclamation fully functional
   under uniform+varied churn (zero steady-state growth). File-size hysteresis is
   high-water-mark behavior only.
2. P-009/PATCH 0009: compaction crash-safety hardened this program (directory fsync).
3. D-003: version pinning bounded-cost; no compounding pressure toward compaction need.

## Verdict
- **Auto-compaction heuristics REJECTED**: the motivating defect (fragmentation-driven
  unbounded growth) does not exist. High-water-mark sizing means post-compaction files
  re-grow to the same plateau if the workload's peak-live-population is unchanged —
  compaction only helps when peak usage was transient (one-time bulk import, data purge).
  Automatic triggering cannot distinguish transient from steady-state peaks and would
  cost full-file rewrites (IO amplification + blocking) for zero durable benefit in the
  steady-state case.
- correct remediation exists and is already exposed: `shouldCompactOnLaunch` — the
  APP knows when a purge/bulk-import happened; guidance documentation is the deliverable.
- compaction cost characterization: measured this program incidentally (P-009 validation:
  524KB -> 68KB compaction fast at small scale); full cost-curve measurement folded into
  V-001 matrix as low priority — not a blocker since automation is rejected anyway.

## Acceptance mapping
- evidence-based decision: REJECT automation; guidance outcome — documented in this report
  for app developers: use shouldCompactOnLaunch after known-transient peaks (imports,
  purges); do not compact on a schedule.
