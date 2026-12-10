# H-004 — live-results re-evaluation granularity — verdict
**Date**: 2025-12-09 · **Status**: COMPLETE — scaling characterized; existing granularity already correct

## Evidence synthesis (L-002 + H-001 + h003-final)
1. granularity is ALREADY not-full-rerun in the common case (L-002 source audit):
   per-table version tracking skips re-execution entirely when involved tables are
   unchanged; unchanged-table commits cost only per-object modification checks.
2. when re-evaluation DOES run (involved table changed), cost scales with scan extent
   and match count: few-match (1k/100k) 32us vs many-match (89k/100k) 209us = 6.6x.
3. worst measured re-evaluation at 100k ~0.2-0.35ms per listener query — at 60fps frame
   budget (16.6ms) a single listener costs 1-2% of frame per committing frame.
   Dominance requires many simultaneous listeners (10+) on scan-heavy shapes at 100k+
   scale — measurable but not the common mobile shape.

## Verdict
- full-query re-execution is NOT the default path — version-gated skipping already
  provides the granularity the task worried about; incremental view maintenance
  machinery REJECTED (complexity unjustified: worst case is sub-ms at realistic scales).
- scaling guidance for app developers: prefer selective predicates on hot tables;
  listener count on scan-heavy queries is the multiplicative risk factor, not per-query cost.
- genuinely-open residual: 1M-row re-evaluation scaling (folded into H-001 1M leg) —
  at 10x linear growth the worst shape hits 2-3ms; still sub-frame for single listeners.
