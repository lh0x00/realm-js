# B-006 — off-thread query handoff API — design verdict
**Date**: 2025-12-09 · **Status**: design COMPLETE — conditional-prototype verdict

## Architecture correction (from D-003)
No frozen-object machinery exists in this branch. But ThreadSafeReference (TSR) DOES
exist in core object-store and supports Results/Object/List payloads WITHOUT requiring
freeze: TSR internally holds the source read transaction (version pin) until the
payload is resolved into the destination Realm instance. This is the exact machinery
an off-thread query API needs — no new core invention required.

## Design (feasible with existing machinery)
```
const ref = await realm.queryAsync("Item", "filtered 'x > 5' sorted 'y'");  // ergonomics TBD
// internally:
// 1. worker-thread Realm instance (same file) evaluates the query fully
// 2. TSR created from the resulting Results; posted to requester
// 3. requester resolves TSR into its own Realm instance -> live Results view
```
Key correctness properties inherited from core: TSR resolution is version-coherent
(the resolved Results reflects a version >= evaluation version, exactly as if the
query had run locally at resolve time — actually resolution re-attaches at the
destination's current version, semantics MUST be documented as such).

## Cost-benefit analysis (honest)
- Benefit: removes 15ms-class sorted-20k evaluation + 2-3ms-class scans from the UI
  thread (J-004 measurements). Real for mobile worst frames.
- Costs/risks:
  1. version pinning for the handoff duration — bounded but real (D-003: bounded-cost,
     yet a slow requester extends the pin — sliding-pin amplification possible)
  2. resolution itself requires evaluating+diffing at the destination version — cost
     NOT obviously << re-evaluation for cheap queries; win exists only for expensive
     sort/scan shapes. MUST be measured per shape before shipping API surface.
  3. worker ownership: realm-js-managed pool adds a threading model to a library that
     currently has none in JS-land — significant maintainability surface; host-provided
     workers (RN JSI doesn't even support real workers on main architecture) limit
     portability — honest platform caveat.
- Existing alternative already covers part of the need: writes are already off-thread
  (writeAsync); for reads, pagination/windowing at the app layer avoids worst-case
  evaluations without new machinery.

## Verdict
**Conditional — design documented, prototype gated**: implement ONLY IF the Q-005/V-001
measurement matrix shows real apps hit the worst-frame query shapes irreducibly (i.e.
windowing insufficient). The blocking shapes measured in J-004 are all avoidable via
query construction at app level EXCEPT sorted-large-set evaluation — narrow the API to
exactly that shape if pursued (`sortedAsync` rather than general `queryAsync`).
No core blockers exist; the work is binding+JS+worker-model, not storage engine.
