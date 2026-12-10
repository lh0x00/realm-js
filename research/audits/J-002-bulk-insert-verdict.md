# J-002 bulk-insert feasibility — measurement verdict
**Date**: 2025-12-09 · release build

## Cost decomposition (per object, 6-property schema, batched ingestion)
| shape | µs/object | interpretation |
|---|---|---|
| full 6-property POJO | 16.5 | realistic ingestion |
| primary-key-only | 9.7 | core-write floor — object creation + storage allocation |
| delta (boundary+crossing work) | 6.8 | **~41% of ingestion cost is property-boundary work** |

## Verdict: marginal-positive — prototype justified only if ingestion is production-critical
1. the crossing-COUNT reduction a bulk API offers (1/batch vs 6+/object) is real,
   but measured cost share caps the upside at ~1.2-1.6x ingestion speedup —
   NOT the 10-1000x the task hypothesis imagined (that conflated crossing count
   with crossing cost share)
2. the majority cost (9.7µs floor) is core-side object creation — untouchable by
   any binding-layer API; it is the same freelist/storage-allocation cost I-001
   profiled in the write path
3. implementation complexity is materially higher than J-005 (write path validation,
   per-object error semantics mid-batch, type conversion for all column kinds)
4. DECISION: defer implementation behind demonstrated production need; record as
   designed-but-not-built. Ingestion optimization exists TODAY via writeAsync
   batching (B-001) which amortizes the commit-level costs — the correct first lever.
**J-002 investigation closed with measurement verdict. J-domain program state:
J-001 done (boundary cost quantified), J-004 done (blocking audit), J-005 shipped
(read-side bulk), J-003 rejected (architecturally blocked), J-002 deferred-by-evidence.**
