# D-005 — append-only commit-record feasibility study (WAL-inspired)
**Date**: 2025-12-09 · **Status**: feasibility report — explicit verdict: **NO-GO for this fork, with precise respawn conditions**

## 1. The residual gap — measured post-C-002 evidence
| protocol | tiny-commit cost | vs WAL reference |
|---|---|---|
| legacy plaintext | 335µs | 14x |
| minimal2 plaintext | **135µs** | **5.6x** |
| SQLite WAL single-fsync reference [R07] | 24µs | 1x |

A 5.6x structural gap remains after the sync-protocol program. The task's dependency
gate (C-002/006 + D-001 + production measurements complete) is satisfied — this report
is the deliverable.

## 2. Why shadow paging cannot reach 1 sync/commit
Shadow paging's commit requires: (a) writeout of dirty pages to FREE space must be
durable before (b) the selector/top-ref flip that publishes the version — two ordered
durability points, because the flip must never reference undurable data. minimal2
already compresses this to the essential minimum: writeout coverage rides on the
pre-selector barrier (F_BARRIERFSYNC semantics) — the measured 135µs floor is the
barrier pair plus writeout write-through cost. WAL avoids the second ordering point
because commits are append-only: the commit record itself IS the data — one flush of
the log tail carries both payload and the commit marker atomically.

## 3. Design sketch (prototype-quality, as tasked)
Commit-record journaling for small transactions:
- small commits (below a page-count threshold) append a checksummed commit record
  (changed pages + HMAC chain) to a journal region instead of immediate shadow-paged
  writeout; one fsync of the journal tail = strict durability at WAL cost
- journal checkpoint migrates records into shadow-paged main file lazily (batch,
  amortized), reusing the existing writeout machinery
- readers use the journal as a WAL-index overlay for versions newer than the last
  checkpoint — the hard part: realm's mmap-based zero-copy read path assumes data at
  final locations; an overlay breaks pointer-stable reads for overlapping versions
- encryption composition: journal records need independent IV/HMAC chaining (the
  existing per-page crypto doesn't compose over append records trivially)
- multi-process: the lock-file shared-memory coordination would need a journal-state
  region (write/read watermark protocol)

## 4. Honest cost-benefit
**Costs**: format change (dual-format compatibility machinery permanent); read-path
surgery at the zero-copy core invariant (the highest-risk possible change surface —
every read must consult overlay state); encryption redesign; multi-process protocol
redesign; checkpoint migration correctness (a second writeout path to keep correct
forever). Estimated epic-scale effort with the regression surface of the entire
storage engine.

**Benefits**: 5.6x tiny-commit latency improvement for strict-durability commits —
but ONLY for workloads that are (a) strict-durability synchronous-commit-bound AND
(b) tiny-commit-shaped. Measured reality from this program: writeAsync batching
already amortizes strict durability to ~90-105µs/commit end-to-end for asynchronous
workloads (the realistic production shape), and S2-style batch ingestion shows small
residual gains available (1.16x). The remaining gap affects ONLY synchronous
strict-commit tiny-write latency — a shape the SDK already provides the correct
answer for (writeAsync).

## 5. Verdict: NO-GO
The benefit is narrow (one commit shape, already mitigated by the shipped writeAsync
path) and the cost is the largest possible regression surface (read-path invariant +
format + encryption + multi-process). Engineering-requirement check: "prefer
measurable system-level improvements over speculative micro-optimizations" and the
reuse-first principle both argue against; B-001 writeAsync already captured most of
the practical value at a fraction of the cost.

**Respawn conditions** (explicit): (1) a demonstrated production workload that is
synchronous-strict-commit-bound AND cannot use writeAsync batching, with measured
evidence the 135µs floor is the bottleneck; (2) upstream realm adopting a journaling
format natively (making the format-compat cost theirs). Until then, D-005 is closed
as a researched-and-rejected direction with the design preserved for reference.
