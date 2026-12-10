# D-003 — version pinning and storage retention — verdict
**Date**: 2025-12-09 · **Status**: COMPLETE — architecture-corrected scope; pinning bounded-cost in measured workloads

## Architectural discovery (scope-changing)
**This realm-js branch has NO frozen-object machinery at all**: no freeze API in the
JS surface, no frozen_objects.hpp in core object-store, nothing in the binding spec.
The original task premise ("a frozen object held in JS pins native versions regardless
of refcounting") DOES NOT APPLY to this architecture. The pinning surface reduces to:
(1) live Realm instances' current read transaction; (2) live Results/object views
between refreshes; (3) listener/notification lag.

## Measurement (release build, byte-exact — bench/d003-pinning.mjs)
A/B churn probe — 40 cycles x (insert 100 varied-size + trim rolling window):
| configuration | trajectory | final |
|---|---|---|
| control (single instance) | 256 -> 512KB plateau at cycle 10 | 512KB |
| idle second instance pinning its open-time version | IDENTICAL 256 -> 512KB plateau | 512KB |

**Single-version pinning is bounded-cost**: shadow paging retains the pinned version's
referenced pages, but that retention is bounded by the pinned version's own size —
it does not compound. Once the file reaches the churn high-water mark, no additional
growth occurs in either configuration.

## Verdict
- The unbounded-growth-by-pinning hypothesis is REJECTED for static pins with evidence.
  Realm's MVCC correctly reclaims all unpinned intermediate versions.
- The genuine residual risk is a SLIDING pin: a reader thread whose event loop lags
  continuously advances-but-behind the writer, keeping a moving window of versions
  unreclaimable — plus notification-listener backlog equivalents. This is inherently
  an application threading-problem (event-loop starvation), detectable as file growth
  correlated with reader lag, not a database defect. Mitigation is app-level: keep
  reader threads responsive, close unused instances promptly (close() releases the pin).
- JS-GC pinning latency concern (original task text) does not apply: no frozen objects;
  live objects advance with their Realm's transaction and do not independently pin.
- No core work spawned. Monitoring guidance documented for app developers instead.

## Impact on spawned/related tasks
- **B-006 premise partially invalidated**: there is no frozen-results machinery to expose
  via thread-safe handoff because freeze does not exist in this branch. B-006 rescoped
  accordingly (thread-safe handoff of live-architecture results — likely rejected, since
  ThreadSafeReference exists in core precisely for the supported patterns).
