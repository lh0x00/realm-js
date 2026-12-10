# H-001 — query performance baseline — INITIAL leg (macOS release build)
**Date**: 2025-12-09 · **Status**: initial baseline captured; full acceptance pending (1M scale + second platform)

## Fixture: 10k records, indexed+non-indexed numeric/string columns (bench/h001-matrix.mjs)
Latencies in ms (p50); ratios within single run are noise-resistant; absolute values
machine-dependent (loaded machine during capture — treat as upper bounds).

| shape | p50 ms | notes |
|---|---|---|
| fullScanCount | 0.006 | count-only, lazy — trivial |
| indexedEquality (num, 100/10k match) | 0.010 | |
| scanEquality (num) | 0.011 | columnar scan is FAST at 10k — ~1ns/record |
| indexedStrEq (50/10k match) | 0.009 | |
| scanStrEq | 0.041 | **string index gives 4.6x** |
| containsCS (scan col) | 0.036 | substring scan |
| containsCI | 0.047 | case-insensitive penalty only 1.3x at 10k |
| containsCSidx (indexed col) | 0.036 | **identical to scan: CONTAINS ignores index (expected — substring inherently unindexable)** |
| rangeScan | 0.047 | |
| sortedFull (count-only) | 0.006 | LAZY — count does not force sort; see J-004 for materialized costs |
| chained AND | 0.021 | index-led chain benefits |
| orHeavy (4-term OR) | 0.037 | no index union observed |
| pkLookup (x100) | 0.065 | ~0.65us/lookup |

## Key structural findings
1. **Columnar scans are fast enough at 10k scale that numeric indexes barely matter (1.1x)**.
   Index value is scale-dependent — H-001 full matrix must include 100k/1M fixtures before
   any index-gap verdict (H-003 input).
2. **String equality indexes DO matter even at 10k (4.6x)** — hash/probe beats memory-scan
   of variable-length strings.
3. CONTAINS never uses the index (1.0x vs scan) — inherent to substring semantics, not a
   defect; case-insensitive costs only 1.3x extra at this scale — the historical claim
   "case-insensitive bypasses indexes" is moot since CONTAINS is scan-only anyway.
   (Equality-CI not yet measured — matrix gap.)
4. Count queries are lazy/cheap; sorted cost invisible without forced materialization —
   harness must force iteration (J-004 methodology) for representative numbers.

## Caveats / remaining acceptance gaps
- scale: 10k only; 100k/1M legs pending (cache-residency inversion expected — scan costs
  should grow superlinearly while index costs stay flat: the crossover IS the index-value story)
- platforms: macOS only; Android+Linux host-blocked per C-003 constraints
- equality-CI, link traversal, aggregation, backlinks legs missing
- CPU-profile hotspot ranking not yet produced — pending calm-machine profiling window


## Scale-crossover leg — 100k fixture (bench/h001-matrix-100k.mjs, same shapes)

| shape | 10k p50 | 100k p50 | growth |
|---|---|---|---|
| scanEquality (num) | 0.011 | 0.029 | 2.6x (sublinear — cache effects) |
| scanStrEq | 0.041 | 0.318 | 7.8x |
| indexedEquality | 0.010 | 0.015 | 1.5x |
| indexedStrEq | 0.009 | 0.012 | 1.3x — near-flat |
| containsCS | 0.036 | 0.273 | scan-bound |
| containsCI | 0.047 | 0.381 | |
| rangeScan | 0.047 | 0.353 | |
| orHeavy | 0.037 | 0.240 | |
| chained | 0.021 | 0.098 | |
| pkLookup x100 | 0.065 | 0.089 | flat — hash probe scale-independent |

### Index-value verdict (macOS leg)
- **string equality index: 4.6x at 10k -> 26.5x at 100k** — value grows steeply with scale;
  indexed cost near-flat (1.3x for 10x data) vs scan linear+.
- **numeric equality index: 1.1x -> 1.9x** — modest but growing; columnar scan of ints is
  extremely cache-efficient, so crossover is late. Verdict: numeric indexing justified
  mainly for large tables / high selectivity queries; low-selectivity numeric scans are
  cheap enough at mobile scales to not dominate.
- worst measured scan shape at 100k: rangeScan/string scans ~0.3ms per count evaluation —
  relevant for live-query UIs re-evaluating per commit (H-004 input: at 60fps frame budget
  ~16ms, one re-evaluation is 2% of frame — NOT dominant unless multiplied across many
  listeners or larger tables; 1M leg still needed for mobile-worst-case).
