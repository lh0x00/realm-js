# P-006 — Storage-path FIXME/TODO Defect Sweep — Triage Report
**Date**: 2025-12-09 · **Revision**: realm-core cccb3ca (v14.14.0) · **Status**: COMPLETE
**Method**: exhaustive grep of FIXME across storage-critical files + object-store commit/notify paths, manual classification of each hit.

## Correctness class (spawn/verify against existing tasks)

| # | Location | Content | Disposition |
|---|---|---|---|
| 1 | `util/encrypted_file_mapping.cpp:589` | IV-table write lacks barrier before ciphertext — power-loss reorder → unrecoverable pages | **already G-001 (P0)** — confirmed verbatim in pinned revision |
| 2 | `db.cpp:1587` | compact() not crash-safe on Windows, may corrupt database (upstream issue realm-core#4111) | **already P-004** — confirmed present |
| 3 | `object-store/shared_realm.cpp:279` | **NEW**: first-open initialization path not multi-process-safe (nor multi-thread without external sync) — schema/file initialization race when multiple processes open simultaneously | **SPAWNED → P-007** (new correctness investigation, see below) |
| 4 | `util/file.cpp:1057` | fsync POSIX vagueness — implementation may not guarantee disk write without _POSIX_SYNCHRONIZED_IO | **informational** — consistent with research [R02/R03] platform analysis; per-platform protocol work in C-tasks already addresses actual semantics; no new task |

## Performance/informational class (feed existing investigation tasks)

| # | Location | Content | Disposition |
|---|---|---|---|
| 5 | `util/file.cpp:998` | no fallocate on macOS (reference SO post) | input to **F-001** preallocation evaluation |
| 6 | `util/file.cpp:1001` | Windows CreateFileMapping could grow atomically | input to **F-001** |
| 7 | `util/file.cpp:491` | Windows share_mode should be zero for unmanaged groups | low-value correctness-adjacent; **deferred** — unmanaged Group use rare in realm-js; noted here, no task (would be cosmetic hardening) |
| 8 | `object-store/impl/realm_coordinator.cpp:760` | notifier wakes workers of ALL processes | **already K-002** |
| 9 | `array.cpp:195,326,448` | bitscan table lookup / loop optimization / width-division optimization | input to **I-002** SIMD audit — evidence that historical optimization notes exist in array layer |
| 10 | `array_integer.cpp:167,207` | find_all index-adjustment constraint + "optimize this" (chunk copy) | input to **I-002**; #167 is a *correctness constraint on technique*, not a defect |
| 11 | `cluster.cpp:1050` | validation should move to callers; query subsystem may pass unvalidated key | **internal invariant note** — noexcept removed as mitigation; input to H-001 audit scope, not standalone defect (no user-visible failure path identified) |
| 12 | `cluster.cpp:1110,1181` | uniqueness check missing in validation; nullable primitives incomplete | input to H-001/H-domain correctness scope — validation-completeness gaps in debug verification helpers, not commit-path defects |

## Verdicts

- Zero unclassified correctness FIXMEs remain in storage/commit paths. ✔ acceptance criterion met
- One NEW correctness-relevant finding spawned as **P-007** (multi-process first-open race).
- No surprises: the two known defects (G-001, P-004) confirmed verbatim in pinned revision.
- Array/cluster FIXMEs are performance notes, not defects — correctly routed to investigation tasks rather than manufactured implementation work.

## P-007 (spawned, added to canonical backlog)

**Multi-process first-open initialization race** — shared_realm.cpp:279 FIXME: initialization of a new Realm file is not safe under concurrent multi-process (or externally-unsynchronized multi-thread) first-open. Needs: reproduction analysis, severity assessment (does file creation + initialization interleave corrupt?), fix design (flock/O_EXCL creation protocol). Priority P1-candidate pending severity assessment — first-open race in production mobile apps with extensions/app-groups (multiple processes opening same realm) is a REAL scenario on iOS.
