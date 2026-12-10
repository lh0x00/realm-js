# M-003 — crash-recovery "stall" — RESOLVED: layered harness artifacts, no database defect
**Date**: 2025-12-09 · **Status**: CLOSED — misdiagnosis fully unravelled; crash-consistency validated at scale

## Verdict
No database recovery stall ever existed. The "OPEN-STALL" signal was three independent
harness defects layering into a convincing false positive:

1. **Event-loop liveness (dominant)**: realm-js keeps node's event loop referenced even
   after `realm.close()` (upstream-known behavior). `verify-child.mjs` had no explicit
   `process.exit` — the verifier process NEVER terminated regardless of crash/clean state
   (deterministic 8/8 reproduction), and the matrix read non-exit as "stall". Diagnosis
   was confused by early stack samples showing an idle process in kevent — because the
   work had COMPLETED and only liveness remained.
2. **Pipe truncation on exit**: initial fix attempt with `process.exit(0)` truncated
   the async stdout pipe write — output loss looked like verification failure.
   Fixed with synchronous `writeSync(1, ...)`.
3. **acked initialized to 0 instead of -1**: commit id 0 is valid; trials killed during
   initialization (before any ACK) compared `maxId(-1) < acked(0)` producing false
   DURABILITY-VIOLATION readings.

## Evidence trail (decisive experiments)
- Same crashed file opens in 4ms minutes after "stalling" for 45s+ — file state never bad
- Recovery timing does NOT scale pathologically with version depth: 1378-version crash
  recovers in 2ms in-process; large-commit crashes in 2-41ms
- Fresh-process verifier on crash-killed db: correct JSON output produced at 76-110ms
  consistently — then process idles forever with zero blocked threads (kevent/cvwait only,
  no realm frames, no mutex waits — dead-owner-mutex theory ruled out by direct evidence)
- Bisect: hang occurs with bare open+close, clean or crashed db alike — crash-irrelevant

## What is TRUE in the original observations
- Database recovery correctness was NEVER violated: every completed verification showed
  contiguous prefix integrity and zero acknowledged-commit loss
- The process-liveness trait is real but upstream-known and crash-independent — severity:
  usability nuisance for CLI tools, not a correctness defect. Recorded as separate
  low-priority item (P-011 spawned).

## Validation unlocked (Q-003 harness now fully functional)
Post-fix kill-matrix at scale, 2025-12-09, release build:
- **12/12 PASS legacy protocol** (results/crash-1796814538760.json)
- **12/12 PASS minimal2 protocol** (results/crash-1796814532955.json)
- Matrix covers encrypted+plain × tiny-commit+large-commit; ~2900 acknowledged commits
  across trials; zero durability violations, zero inconsistencies, zero stalls
- maxId == acked in nearly all trials (exact durability); occasional maxId == acked+1
  is correct conservative-ack behavior (in-flight commit completed before kill)

## Lessons recorded for the program
- Process-liveness must be part of every harness design review in this repo (session-2
  notes documented it for the bench harness but the crash children were missed)
- "Intermittent severe degradation" signals in process-spawning harnesses need an
  exit-vs-work decomposition check before database-level root-cause investment
