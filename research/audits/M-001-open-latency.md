# M-001 — open/migration latency baseline — initial verdict
**Date**: 2025-12-09 · **Status**: initial baseline COMPLETE — mobile-matrix measurement is cross-platform work

## Measured open latencies (release build, macOS node; magnitudes structural)
- first open with schema creation (2 tables): **18.0ms**
- reopen existing file (20k objects, same schema): **16.8ms**
Key inversion: reopen is NOT materially cheaper than first-open-with-schema — schema
comparison/validation and file-setup/mapping dominate over schema creation. For mobile
cold-start budgets: a single Realm open at this scale can consume an entire frame or more;
the async `Realm.open` API exists and is the correct remediation for startup paths.

## Decomposition hypothesis (source-informed, not instrumented — recorded honestly)
Open path phases: file/lock setup + SharedInfo attach, memory-mapping initialization,
schema read+compare+validate, coordinator/worker spin-up. The 16.8ms reopen of a small
file suggests fixed-cost dominance (setup+schema) rather than file-size scaling at this
magnitude — migration-execution scaling untested here (no migration case measured).

## Verdict
- Adequacy assessment: opens are expensive enough to matter for mobile cold start but the
  correct mitigation already EXISTS in API form (async open + progress); no core defect
  or obvious waste identified at this measurement depth.
- Migration-distance scaling measurement remains genuinely open — spawned into the
  V-001/Q-004 measurement matrix rather than as standalone work.
