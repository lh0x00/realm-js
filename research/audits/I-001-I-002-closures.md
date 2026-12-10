# I-001 allocation profiling + I-002 SIMD audit — closures
**Date**: 2025-12-09 · Instruments `sample` technique, release build, write-heavy loop
(20 objects/commit, 30s continuous)

## I-001 verdict: write-path cost is freelist bookkeeping, not malloc

Hot frames by frequency (write-heavy workload):
1. **GroupWriter::FreeSpaceEntry / recreate_freelist / move_free_in_file_to_size_map —
   ~118/515 realm frames (~23%) — the dominant write-path cost**
2. Array::insert + do_write_deep — writeout tree traversal
3. malloc proper (_xzm_malloc_tc): ~8 frames — **raw allocation is minor**

Interpretation:
- per-commit freelist reconstruction (`recreate_freelist`) and free-space-map maintenance
  dominate write-heavy workloads — every object creation allocates storage through the
  freelist, and the multimap-based structures are rebuilt/rebalanced per commit
- malloc replacement (jemalloc/mimalloc class optimization) would touch ~2% of the hot
  path — **allocator swapping is rejected as a direction**
- real optimization target if write-path CPU matters: freelist structure efficiency
  (persistent free-space index vs per-commit reconstruction). This is deep-core surgery
  with fragmentation-behavior risk (D-002 showed current reclamation works well) —
  flagged as a research direction, NOT recommended without a demonstrated write-CPU
  production bottleneck. App-level guidance stands: batch writes (fewer commits =
  fewer freelist reconstruction rounds) — already the writeAsync recommendation.

## I-002 verdict: SIMD audit — marginal opportunity only

- memcpy/memmove resolve to libSystem — already NEON-optimized on Apple Silicon;
  no win available in memory-movement paths
- crypto uses CCCrypt — hardware AES acceleration already
- query evaluation is row-at-a-time volcano-style iteration (query_engine eval pattern) —
  vectorizing it is the only real SIMD candidate, but that is a deep architectural
  rewrite of the query engine (batch predicate evaluation over columnar runs).
  Cost/benefit verdict: NOT appropriate for this fork — upstream-realm-scale project,
  and scan-heavy workloads are already index-avoidable per H-001/H-003 evidence
  (correct index usage delivers 13-296x, dwarfing plausible SIMD scan speedups of 2-4x)

**Both tasks closed with evidence.** No implementation work spawned — the honest
verdict is that neither allocation replacement nor SIMD vectorization clears the
value bar for this fork given existing index/batching leverage.
