# J-004 — JS-thread blocking audit beyond commits
**Date**: 2025-12-09 · **Status**: COMPLETE — blocking budget measured, API recommendations recorded

## Blocking budget (release build, macOS, noisy machine — magnitudes structural not statistical)
Dataset: 20k messages (~100-150B each) + 100 users with links. Frame budget reference: 16.6ms @60fps.

| operation | JS-thread blocking | verdict vs frame budget |
|---|---|---|
| first open with schema creation | 18.0ms | **exceeds 1 frame** — but async API exists (`Realm.open`) |
| reopen existing 20k-object file | 16.8ms | **exceeds 1 frame** — async API exists |
| filter eval 2k-of-20k (one int predicate) | 2.4ms | sub-frame but material per frame |
| materialize 2k objects + field access | 2.2ms | sub-frame |
| link traversal x500 objects | 1.5ms | sub-frame |
| **sorted query over 20k then slice(100)** | **14.7ms** | **~1 full frame — worst measured query shape** |
| write 1k objects (sync commit incl durability) | 5.6ms | sub-frame; writeAsync already solves durability portion |
| delete 1k objects | 2.6ms | sub-frame |

## Key findings
1. **Sort evaluation dominates query-shape blocking**: sorting is executed eagerly inside
   core at query evaluation — full 20k scan+sort for a slice(100) consumption. No LIMIT
   pushdown into the sort. Applications doing sorted large-list UIs pay ~1 frame per
   evaluation; with live-results re-evaluation per commit this compounds (H-004 input).
2. **Opens are the worst single blocking op (17-18ms)** but already have an async API —
   recommendation: documentation-level guidance, no new machinery.
3. Everything else measured is sub-frame individually but composed operations
   (filter+sort+materialize+render) in one frame easily stack past budget on larger data.

## API recommendations
- **ThreadSafeReference infrastructure already exists in object-store and is already
  plumbed for realm handoff** (ProgressRealmPromise). A "background query" API is feasible
  without new core machinery: evaluate query on a worker realm instance (thread-confined),
  freeze results, hand ThreadSafeReference back to UI thread, import as frozen.
  In Node: worker_threads are native; in RN: requires JSI-level worker support — RN-side
  feasibility depends on host app's worker infrastructure, NOT a realm-js blocker per se.
- Recommendation spawn: **B-006 design task — frozen-results handoff API** (evaluate the
  ergonomics: `realm.queryAsync(class).filtered(...).sorted(...)` resolving to frozen
  results). Priority assessment: P2 — the pattern is power-user reachable today via
  manual workers; first-class API mainly buys ergonomics.
- **Sort-cost reduction is a core-level concern, not an API one**: LIMIT-pushdown into
  sorted evaluation is the correct fix for the 14.7ms shape — feed to H-domain as H-005
  candidate (check upstream first: core may already push down limit in some versions).

## Acceptance mapping
- blocking-budget table: done (above)
- API recommendation: done (B-006 spawn + H-005 candidate)
