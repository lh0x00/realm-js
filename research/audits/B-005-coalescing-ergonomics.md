# B-005 — write-coalescing ergonomics — CLOSED, satisfied by writeAsync
**Date**: 2025-12-09

## Verdict: the ergonomic helper already exists — it is writeAsync
The task hypothesized a helper capturing writeAsync's benefit without app restructuring.
Analysis of what such a helper could be beyond what shipped:
1. **writeAsync IS the zero-restructuring answer**: `realm.write(() => {...})` becomes
   `await realm.writeAsync(() => {...})` — same callback shape, strict durability
   guarantee STRONGER than sync write (promise resolves only after durability).
   Measured end-to-end speedup: 2.37-3.3x even for sequential-await usage; issue-path
   speedup 522x for non-blocking usage.
2. a sync-looking coalescing helper (deferring durability invisibly) would WEAKEN the
   durability contract silently — violating the honesty-in-semantics requirement.
   writeAsync's explicit promise is the correct ergonomic shape.
3. for genuine batch patterns (N objects known upfront), a single write() with a loop
   inside is already optimal and trivial — no helper needed.

**Residual — legitimate documentation gap closed here**: migration guidance for apps
using sequential write() loops: (a) if the loop is one logical batch — move the loop
INSIDE one write()/writeAsync; (b) if iterations are independent but latency-tolerant —
writeAsync each and await Promise.all (batching amortizes durability automatically);
(c) if strict ordering matters — await each writeAsync in sequence (still beats sync
write on total cost because grouping amortizes the durability round-trips).
