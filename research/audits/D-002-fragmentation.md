# D-002 — free-space fragmentation and reclamation under churn — verdict
**Date**: 2025-12-09 · **Status**: COMPLETE — reclamation functional; hysteresis = high-water-mark; no allocator work justified

## Measurements (release build, byte-exact — noise-immune)

### Probe 1 — uniform-size churn (bench/d002-churn.mjs)
60 cycles x (insert 500 + delete 500) = 30,000 inserts + 30,000 deletes, 100-byte payloads:
file constant at 128KB across ALL cycles — zero growth. Perfect space reuse.

### Probe 2 — varied-size churn (bench/d002-varied.mjs)
80 cycles x (insert 200 + trim to 2000-object rolling window), payload sizes varying
deterministically 50-2000 bytes (~12k+ inserts/deletes after steady state):
| cycle | fileKB | live |
|---|---|---|
| 0 | 256 | 200 |
| 20 | 3072 | 2000 |
| 40 | 3072 | 2000 |
| 60 | 3072 | 2000 |
| 79 | 3072 | 2000 |
Growth to the high-water mark (needed for 2000 live varied-size objects), then FLAT —
freelist size-matching reuses freed slots across the 40 distinct size classes without
fragmentation-driven growth.

### S3 scenario hysteresis (Q-005 baseline)
TTL-churn scenario showed fileBytes ratio 8x seed — explained NOT as fragmentation but
as high-water-mark behavior: peak live population during churn cycles requires the
larger file; after population drops the file does not shrink (no online shrink exists
in Realm — documented behavior), but it also does not grow further.

## Verdict
- **No allocator defect exists.** Freelist reclamation is functional under both uniform
  and varied-size churn at compressed-hours scale. Fragmentation-growth hypothesis REJECTED
  with evidence.
- File-size hysteresis (grows-never-shrinks) is confirmed real but is high-water-mark
  behavior by design, and the mitigation ALREADY EXISTS: compaction (whose crash-safety
  gap was closed by P-009/PATCH 0009 this program). Online defragmentation machinery NOT
  justified — would add complexity to the allocation hot path for no measured benefit.
- Residual genuinely-open question belongs to D-003, not here: pinned versions (frozen
  objects/listeners/JS-GC retention) prevent reclamation *across versions* — that is a
  version-pinning phenomenon, not allocator fragmentation, and is D-003's exact scope.

## Acceptance mapping
- fragmentation curve + reclamation efficiency: curves above; reclamation efficiency
  measured as ~100% within-pattern (zero steady-state growth)
- implement-or-defer verdict: DEFER/REJECT allocator work with evidence — documented above
