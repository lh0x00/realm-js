# H-002 — query construction/reuse cost — verdict
**Date**: 2025-12-09 · **Status**: COMPLETE — measured verdict

## Measurements (release build, microseconds, p50 of 200 iters — bench/h002-construction.mjs)
| operation | cost us |
|---|---|
| objects() base | 2.0 |
| filtered() construct only (parse+build, lazy) | 10.2 |
| filtered() construct + evaluate (.length) | 14.7 |
| re-evaluation of SAME Results object | 4.0 |
| complex predicate construction (OR/AND mix) | 14.1 |

Derived: evaluation-only cost ~= 4.5us; **construction share of repeated-query cost is
~70%** (10.2/14.7) — far above the 20% materiality threshold in the task acceptance.
Parse cost scales with predicate complexity (10.2 -> 14.1us for OR/AND mix).

## Verdict — correct remediation is EXISTING capability, not new machinery
The threshold test passes, but implementing a binding-level query-parse cache is the
WRONG layer: realm-js Results objects are LIVE — they auto-advance versions and
re-evaluate internally on change notification. The correct pattern for the motivating
use case ("apps re-filter per render") is to construct the filtered Results ONCE and
hold it: the object stays current with zero reconstruction cost, and its re-evaluation
is internally optimized by the notifier pipeline (L-002: per-table version tracking
skips re-runs entirely when involved tables are unchanged).
- A binding cache would only serve apps ignoring the live-Results pattern, and would
  add key-management/args-equality/lifecycle complexity to the hottest API surface.
- REJECTED: binding-level parse cache. ACCEPTED as action: documentation guidance —
  "hoist filtered Results; never re-filter per render" — belongs in API docs/comments.
- Residual legitimate case for parse caching: genuinely dynamic predicates generated
  per interaction (search-as-you-type). Even there, construction at 10-14us amortizes
  fine against network/debounce timescales — not a binding problem.

## Acceptance mapping
- measured verdict: construction material (~70%) BUT correct fix is existing live-Results
  pattern; cache machinery rejected with evidence per engineering-requirements reuse-first
