# B-004 — adaptive batching investigation verdict
**Date**: 2025-12-09 · **Status**: COMPLETE — verdict with measured evidence

## Measured batching economics (release build, writeAsync burst probes)
- depth ~20 commits: ~200us/commit amortized
- depth ~100 commits: ~90-122us/commit amortized
- depth ~400 commits: ~105us/commit amortized
- synchronous individual commit (same steady-state file): ~290us/commit best-case
  (machine noise inflates absolute numbers; ratios are the evidence)

Interpretation: amortization benefit accrues strongly up to depth ~100 (ordering cost
spread across more commits), then flattens — marginal gain beyond ~100 is small because
per-commit writeout cost dominates the residue. There is no evidence of degradation at
depth 400 — deeper batches do not get worse within observed range.

## Structural batching mechanics (source-verified)
- batching is demand-driven, not timer-driven: commits accumulate in-memory
  (commit_to_disk=false) while the write queue has pending work; when the queue drains,
  the batch finalizes durability. No explicit depth cap was found in the coordinator/
  transaction path — depth emerges from arrival burstiness vs writeout+sync latency.
- therefore "adaptive batching" in the timer/cap sense largely ALREADY EXISTS implicitly:
  batch depth automatically grows exactly when the producer outruns the syncer.

## Verdict
- **No new batching machinery justified.** The implicit demand-driven batcher already
  adapts depth to load; adding timer-based or cap-based tuning would add complexity for
  unmeasured gain. The documented "up to 20 commits" note in early writeAsync docs was
  observational, not a design cap — depths of 100+ occur naturally in bursts.
- The remaining latency-vs-throughput lever is NOT batching depth but the sync cost
  itself (addressed by C-002 minimal2/C-006 — the correct layering).
- Action completed: writeAsync docs corrected where they implied a fixed depth cap.
- Residual genuinely-open question (low priority): batch depth under sync ingestion
  patterns is bounded by how fast the producer thread can post — JS-side writeAsync
  issue cost (~0.2-0.6ms per call orchestration) is now the depth-limiting factor in
  burst tests, not core. This is a J-domain boundary-cost observation, not a batching one.

## Acceptance mapping
- investigation verdict with measurements: done; no spawned implementation work (rejected
  with evidence — implicit batching already adaptive)
