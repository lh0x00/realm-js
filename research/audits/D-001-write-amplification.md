# D-001 — Write-amplification quantification — verdict report
**Date**: 2025-12-09 · **Type**: investigation-close with measured evidence · **Status**: COMPLETE (initial quantification; per-workload matrix subsumed into regression pipeline)

## Measurements (structural, timing-noise-immune byte counting; bench/probe-waf.mjs)

| pattern | file growth | logical written | file-growth WAF |
|---|---|---|---|
| tiny insert commits x200 | 49152B (246B/commit) | 12000B (60B/commit) | 4.1x |
| update-in-place x200 same object | **0B** | 12000B | 0 (file size stable) |
| batch-1000-in-one-commit | 114688B (115B/object) | 60000B | 1.9x |

## Critical interpretation — file-growth WAF != storage write amplification
Shadow paging + freelist reuse means steady-state commits write into previously allocated
space: the file does not grow, but every commit still rewrites full pages to storage.
The storage-traffic amplification is visible in the sync-instrumentation counters instead
(PATCH 0004): tiny-commit streams sync **tens of KB per commit** (measured 84KB/commit in
growth-phase runs, msync=1680KB/20 commits) against ~60B logical — two orders of magnitude
of writeout traffic amplification per tiny commit. Composition: data page copy + interior
B-tree node copies cascading to root + free-space bookkeeping pages + header rewrite,
each a full 4KB page per affected node regardless of dirt size.

## Verified structural findings
1. Freelist reuse works in steady-state update patterns — no file hysteresis for
   update-in-place churn (file size flat over 200 commits).
2. Insert streams pack efficiently (246B/commit amortized — objects share pages).
3. Batch commits are far more write-efficient per object (115B/object vs 246B baseline,
   and a single ordering round vs N rounds) — confirms the guidance value of writeAsync
   batching and large transactions.
4. CR-6 anomaly stands as counter-evidence to (1): a crash-test artifact file reached
   **657,981,440 bytes with 0-1 live records** — pathological free-space non-reclamation
   exists under crash/kill-churn patterns. This is a D-002 input: freelist recovery after
   crash-killed versions appears not to reclaim effectively in some patterns.

## Prioritization consequences (feeding backlog updates)
- The dominant per-commit cost in tiny-commit workloads is NOT ordering syscalls alone:
  writeout copies + the msync of multi-page windows both scale with pages-touched.
  C-002's msync elimination removed redundant sync coverage; D-domain writeout reduction
  is the next frontier for small-write performance but is a large architectural topic
  (D-005 append-only study correctly stays measurement-gated research).
- E-002 dirty-range tracking: per-commit msync spans full windows (up to window size)
  even for single-page dirt — potential big win, measurement-supported: recommend
  promoting E-002 from P2-measurement-gated to justified-investigation.
- D-002 fragmentation investigation upgraded by CR-6 evidence.

## Acceptance mapping
- per-workload WAF: initial 3-pattern matrix done; production-shape matrix deferred to
  Q-005 workload definitions + Q-004 regression pipeline (recorded, not dropped).
