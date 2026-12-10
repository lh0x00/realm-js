# H-001 1M leg + L-001 scaling matrix — measurement closures
**Date**: 2025-12-09 · release build, calm machine (load ~5)

## H-001 1M-object leg (completes 10k/100k/1M macOS crossover series)

| probe | p50 ms | interpretation |
|---|---|---|
| fullScanCount | 0.013 | count() is size-derived, not a scan |
| indexedEquality (num) | 0.015 | O(log n) — flat across all scales |
| scanEquality (num) | 0.200 | linear scan of 1M numerics |
| indexedStrEq | 0.011 | flat across all scales |
| scanStrEq | 3.252 | 10.2x the 100k value — perfect linear scaling |
| containsCS | 2.767 | scan-dominated |
| containsCI | 3.851 | scan + case-folding cost |
| containsCSidx (on indexed col) | 2.805 | **no better than unindexed — CONTAINS confirmed scan-only** |
| rangeScan | 3.489 | scan+filter composition |
| sortedFull | 0.011 | laziness caveat: sort cost deferred until materialization — NOT evidence sorting is free |
| chained | 0.881 | multi-predicate composition |
| orHeavy | 2.259 | OR chains don't decompose to index unions here |
| pkLookup | 0.108 | object materialization included |

**Index-value crossover across three orders of magnitude (string equality):**
4.6x @10k → 26.5x @100k → **296x @1M** — scales linearly with table size exactly as
theory predicts. Numeric equality: 1.1x → 1.9x → 13.3x (narrower because numeric scan
is cheap per row). Verdict reinforcement: missing indexes are the single largest
query-performance risk at scale; the H-003 CI-equality correction stands (CI uses index).

**H-001 macOS measurement legs COMPLETE.** Remaining acceptance gaps: CPU-profile
ranking (Instruments — technique now proven in the encrypted-floor investigation)
and second platform (host-blocked).

## L-001 listener-scaling matrix (distinct notifiers per listener)

| config | first-callback ms | all-delivered ms |
|---|---|---|
| 1 listener, 1000-row result | 0.97 | 0.97 |
| 10 listeners, 1000-row results | 1.01 | 1.07 |
| 30 listeners, 1000-row results | 1.13 | 1.31 |
| 10 listeners, 100-row results | 0.79 | 0.85 |

**Verdict: near-flat scaling** — 30x listeners costs only +35% latency. Delivery is
dominated by fixed pipeline cost (~0.8-1.0ms: event-loop turnaround + notifier scheduling),
not per-listener diff computation. Implications:
1. listener count is NOT a practical scaling constraint for realistic app shapes
   (dozens of listeners) — the fixed floor dominates everything
2. optimization leverage is in the fixed pipeline (notification scheduling latency),
   not diff computation — consistent with L-002's closure (per-table version tracking
   already eliminates most redundant diff work)
3. L-001 baseline complete for macOS Node: floor ~0.9ms commit-to-callback,
   scaling coefficient ~+0.01ms per additional listener in this shape

## H-001 CPU-profile ranking leg (completes macOS acceptance)

Query-workload sample (scan-heavy mix on 100k objects), hot frames:
1. **Cluster/ClusterNodeInner traversal (~103 frames) — dominant**: row storage access
   through the clustered layout is the top query-evaluation cost
2. Query::do_count (44) — aggregation path overhead
3. ArrayPayload (34) — column array reads within clusters
4. realm::js::node (71) — binding boundary cost visible even in count-only queries
   (query construction + marshaling crossings) — corroborates J-001/H-002 findings
5. Predicate evaluation proper (ParentNode/StringNode) is significant but NOT dominant —
   the cost is in data ACCESS, not comparison logic

**Ranking verdict**: query CPU cost ordering is cluster/array traversal > boundary
crossings > aggregation machinery > predicate logic. Implications:
- vectorization (I-002) would target the traversal+payload access — but the access
  pattern is cluster-tree-pointer-chasing, not flat-array streaming, which is exactly
  why simple SIMD batching is architecturally hard here. I-002 rejection reinforced.
- boundary cost reduction (J-domain) remains the highest-leverage CPU direction for
  object-heavy workloads — J-005 delivered the first increment

**H-001 macOS acceptance COMPLETE**: crossover quantified at 3 scales + CPU ranking.
Only the second-platform leg remains (host-blocked — recorded in V-001 dependencies).

## L-001 storm characterization (acceptance completion, session 7)
50-commit burst (29.4ms total, ~0.6ms/commit) with active listener:
- **51 callbacks delivered — zero coalescing** (ratio 1.02): every commit produces its
  own notification round even when commits outpace event-loop processing
- final state correct (v=50), no drops, no reordering, pipeline kept up (no backlog)
- implication: listeners are state-observers and could legally skip intermediate
  versions, so storm coalescing is a theoretical optimization — but version-gated
  diff skipping (L-002) already bounds the cost, and the pipeline demonstrates no
  backlog at realistic commit rates. NOT a defect; recorded as a measured behavioral
  characteristic. Respawn condition: demonstrated backlog under production storm rates
  (commit rate exceeding ~1.6k/s sustained with active listeners).
**L-001 fully closed: baseline + scaling + storm characterization complete.**
