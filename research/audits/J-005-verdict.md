# J-005 — bulk extraction API — implementation verdict
**Date**: 2025-12-09 · **Status**: SHIPPED with measurement-corrected expectations

## Delivered
`results.plainValues(propertyNames?)` — single-crossing bulk row extraction:
- native `extract_rows` helper: caller-controlled column projection, TableView fast
  path (hoists evaluation + eliminates per-row Results mutex), per-row fallback for
  non-table-backed results
- TS layer: schema-order default projection auto-excluding links/collections,
  explicit projection ordering, per-cell fromBinding conversion identical to
  per-property access semantics, in-place conversion (single allocation pass)
- full type coverage validated: int/bool/double/string/date/objectId/uuid/binary/
  decimal128/mixed — 10/10 correctness suite including ordering, snapshot isolation,
  sorted results, error paths

## Measured performance (release build, 1000-5000 rows, widths 3-12)
- speedup vs per-property extraction: **1.43x-1.80x** consistently across shapes
- correctness parity: exact (same conversion semantics per cell)

## Honest verdict vs design-spec estimate — CORRECTION
The design spec estimated 5-10x from crossing-elimination arithmetic. Measurements
refute this: **per-cell conversion costs (Mixed->JS value construction, bigint
allocation, utf8 copies, fromBinding conversion) dominate BOTH paths** — crossings
were never the dominant cost component at the cell level. What bulk extraction
actually eliminates:
1. per-row JS object-wrapper materialization (the largest real win — visible in
   fixed-cost decomposition: 192us vs 418us per 1000 rows at width-1)
2. N-API callback dispatch + accessor machinery per property access
The residual per-cell cost (~65ns marginal) is conversion-inherent and largely
irreducible within value-semantics parity.

## Scope decisions (documented cuts)
- object-link columns excluded: correct extraction inherently requires per-object
  resolution (getLinkedObject) — no bulk shortcut exists; requesting them throws
  with a clear error. Collection/linkingObjects same.
- typed-array columnar fast path for numerics: evaluated and REJECTED for v1 —
  representation change breaks value parity (typed arrays vs number arrays),
  benefits only numeric-pure extraction shapes, substantial API+native complexity.
  Reopen only with evidence of numeric-heavy extraction dominating real app profiles.

## Regression validation
- writeAsync suite 11/11 PASS on the same binary/build chain
- build-chain fix included: cmake-js configure no longer hardcodes --debug
  (program-wide measurement integrity — Release is now the default build type)
