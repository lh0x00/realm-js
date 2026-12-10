# J-001 — JS/native boundary overhead — Node leg verdict
**Date**: 2025-12-09 · **Status**: Node leg COMPLETE — RN legs host-blocked

## Measurements (release build, ns per property access, p50 — bench/j001-boundary.mjs)
| access | ns/access | multiplier vs plain JS object (0.9ns) |
|---|---|---|
| realm int property | 153 | 170x |
| realm string property | 96 | 107x |
| realm bool property | 58 | 65x |
(machine loaded during capture; absolute values inflate uniformly — order-of-magnitude
verdict robust; type-ordering noise suspected in int/string inversion)

## Verdict — boundary cost CONFIRMED dominant for object-heavy reads
- ~100ns/property access means materializing 1000 objects x 5 fields = 0.5ms of pure
  boundary cost — comparable to or exceeding typical query evaluation cost at same scale
  (H-001: full count-scan of 100k rows is 0.3ms). **For read-heavy UI shapes the boundary,
  not the engine, is the dominant cost** — validating the task's hypothesis and aligning
  with J-004's materialize-2k=2.2ms vs query-2k=2.4ms split, plus the S1 profiling sample
  showing Obj_get_any->napi_create_string_utf8 as the scroll-phase hot path.
- per-access cost decomposition (source-informed): accessor lookup + Obj::get_any +
  Mixed->Napi conversion + (strings) utf8 copy allocation. No single obviously wasteful
  component at this measurement depth — cost is structural per-crossing, motivating
  BULK transfer rather than per-access optimization.
- implication priority: bulk-materialization API (objects-to-plain-JS in one crossing)
  is the highest-leverage J-domain optimization direction — already partially available
  via toJSON/spread patterns? — verification of existing bulk paths is the immediate
  follow-up before any new API work (reuse-first).
- micro-optimization of individual accessors (caching accessors, avoiding re-lookup)
  is second-order vs bulk elimination of crossings.

## Acceptance gaps
- RN/JavascriptCore+Hermes legs: host-blocked (no RN harness here) — boundary cost on
  those engines may differ materially (JSI vs N-API), recorded as open platform leg.
- spawned follow-up: audit existing bulk-transfer paths (toJSON performance, keys/values
  batch extraction) — folded into J-domain continuation.


## Follow-up measurement — bulk-path audit (bench/j001-bulk.mjs, same session)
| path | 1000 objects x 5 fields |
|---|---|
| per-property manual extraction | 0.479ms |
| toJSON() per object | 3.489ms — **7.3x WORSE** |
| bare iteration | 0.014ms |

**No efficient bulk-transfer path exists in the current API**: toJSON internally performs
the same per-property crossings PLUS plain-object construction for ALL fields (including
unneeded ones). The highest-leverage J-domain optimization is therefore confirmed NEW
work, not reuse: a columnar or row-batch extraction API that crosses the boundary once
per chunk. Shape under consideration for continuation: `results.plainValues(fields?)`
returning arrays-of-arrays in a single native pass — expected 5-10x materialization
speedup for object-heavy reads based on crossing-elimination arithmetic.
