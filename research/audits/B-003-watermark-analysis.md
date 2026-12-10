# B-003 — durability watermark — implementation analysis, deferred with evidence
**Date**: 2025-12-09 · **Status**: analyzed — complexity re-rated, deferred

## Analysis correcting the Low-complexity rating
Source investigation findings:
1. **no durable-watermark state exists in core**. latest_version_number (SharedInfo
   offset 16) tracks the latest COMMITTED version — visible in-memory long before
   durability in async mode. The durability watermark (version up to which fsync
   completed) is nowhere recorded — the protocol needs only ordering, not watermark
   state, so it was never tracked.
2. correct implementation requires NEW state updated in multiple commit paths:
   complete_async_commit (async batches — record read_lock.m_version after success),
   the sync commit path (inline durability), plus failure semantics (watermark must
   not advance past failed rounds). Cross-process visibility would additionally
   require SharedInfo layout extension — lock-file format negotiation risk.
3. correctness-under-batching acceptance criterion is the sharp edge: a batch covers
   versions N..M in one durability round; failure mid-round leaves ambiguity about
   the durable prefix that even core cannot resolve (this is exactly why the docs
   mandate close+reopen after storage errors).

## Value assessment — niche, partially already served
- post-crash reconciliation: **already fully served by reopen semantics** — a reopened
  Realm sees exactly the durable state; the watermark query adds no information
  post-crash (the file IS the watermark).
- in-operation durability-lag monitoring: genuine but niche; no known consumer.
- checkpoint logic: served today by awaiting the writeAsync promise of the relevant
  commit (per-commit resolution IS the watermark signal).

## Verdict: deferred — respawn when a concrete consumer exists
The honest cost is medium-not-low (multi-path state plumbing + failure semantics),
the value is diagnostics-niche, and the primary use case is already served by existing
semantics. Per the engineering requirement to prefer measurable improvements over
speculative additions, implementation is deferred until a concrete consumer
demonstrates need. All analysis needed for implementation is preserved here.
