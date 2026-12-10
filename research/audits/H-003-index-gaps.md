# H-003 — index utilization gap analysis — verdict
**Date**: 2025-12-09 · **Status**: COMPLETE for string/numeric equality + contains + range shapes; link/backlink matrix open

## Index-effectiveness matrix (measured, 100k fixture, release build)
| shape | index used? | evidence |
|---|---|---|
| numeric equality | yes (modest value 1.9x — scan is cache-efficient) | H-001 |
| string equality CS | yes (26.5x) | H-001 |
| **string equality CI** | **YES — 17x vs scan, no penalty vs CS** | h003-final: 14us indexed-CI vs 236us scan-CI |
| string CONTAINS (cs+ci) | never — inherent substring semantics | H-001 ratio 1.0x vs scan |
| range scan | scan-bound (0.35ms@100k); index usage unproven either way | H-001 |
| OR across columns | no union evident (8x scan cost) | H-001 orHeavy |
| pk lookup | hash probe, scale-independent flat | H-001 |

## Key correction
**The historical claim "case-insensitive string queries bypass indexes" is FALSE in
this branch**: measured CI equality on indexed column performs identically to CS (14us
vs 16.7us — within noise) and 17x faster than CI scan. App-developer guidance should
NOT discourage indexed CI equality. (CONTAINS remains inherently scan-only regardless
of case-sensitivity — that part of the folklore is inherent, not a defect.)

## Gaps triaged
- no unjustified impactful gap found in measured shapes: every scan-only shape is
  inherently so (substring, OR-union complexity).
- unmeasured: link/list traversal and backlinks index behavior — matrix extension folded
  into the H-001 1M-leg/platform work; no evidence of defects in these shapes exists.
