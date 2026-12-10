# P-003 — Disk-Full / Partial-Write Behavior Audit — COMPLETE
**Date**: 2025-12-09 · **Revision**: realm-core cccb3ca (v14.14.0, vendor submodule) · **Analyst**: Devin

## Write-path structure (verified — determines ENOSPC surfacing)

Two structurally different writeout paths:

| Path | Mechanism | ENOSPC manifestation |
|---|---|---|
| **Unencrypted** writeout | memcpy into mmap'ed windows (window->translate + copy) | write fault allocates filesystem blocks lazily (sparse file) → if disk full: **SIGBUS → process death**. NO signal handler exists anywhere in realm-core (verified: zero sigaction/SIGBUS registration) |
| **Encrypted** writeout | encryption write-barrier → buffered pwrite via `File::write_static` (loops until complete, throws SystemError on error) | ENOSPC surfaces as C++ exception at flush time → propagates → then hits P-002-A poisoning |

Additional verified facts:
- `File::write_static` handles partial writes correctly (loops) — no partial-write corruption from short writes themselves.
- File grows geometrically in slab units (128K min, doubling to 64MB sections — alloc_slab.cpp:446-491) — extension frequency already amortized. **F-001 implication: logical growth is already geometric; the remaining prealloc question is physical block preallocation, not extension count.**
- Physical file extension flows through window-manager logic (`extends_to_match`/`MapWindow` construction); blocks remain lazily allocated (sparse) — `File::prealloc` exists with full platform implementations (posix_fallocate Linux, F_PREALLOCATE Apple, manual fallback) but is used ONLY for attach-time page alignment (alloc_slab.cpp:745) and initial file creation (:835), never for commit-time slab growth.
- ENOSPC during writeout leaves unreachable tail garbage (P-002-C) — no truncation logic exists.

## Failure-semantics matrix — disk full

| Scenario | Observable behavior | Severity |
|---|---|---|
| Unencrypted commit, disk fills before/during writeout | **SIGBUS crash** — no error propagation possible, no cleanup, app dies without diagnostic | HIGH — worst possible failure mode for a mobile-reality condition |
| Encrypted commit, disk fills | SystemError exception → propagates to JS correctly, but instance poisoned (P-002-A: write mutex leaked) | HIGH — accurate error but unrecoverable instance |
| ENOSPC at open/attach (prealloc) | SystemError at open — clean failure, no corruption | LOW — acceptable semantics |
| Repeated fail-retry after ENOSPC | file tail garbage accumulates unboundedly (no truncation) — space amplification exactly when disk is full | MEDIUM |

## Verdicts and spawned/updated work

1. **SIGBUS exposure is a correctness defect class** for the unencrypted default configuration. Two independent mitigation directions:
   - **(a) Physical preallocation of slab growth** — allocate real blocks when extending (posix_fallocate/F_PREALLOCATE already implemented in File::prealloc!). ENOSPC then surfaces as a CATCHABLE exception at allocation time (a controlled point), never as a write-fault SIGBUS. **This upgrades F-001 from pure-performance evaluation to correctness-relevant** — updated in backlog: F-001 now evaluates correctness-first (SIGBUS elimination) with performance as secondary.
   - **(b) SIGBUS handler** — converting SIGBUS to failure is extremely delicate (async-signal-safety, can't continue the faulting write meaningfully); NOT recommended as primary. Rejected as direction except possibly diagnostic improvement.
2. **P-008 scope confirmed and enlarged**: recovery semantics must handle ENOSPC-class exceptions; tail-truncation evaluation becomes more important.
3. Partial-write short-write handling itself is correct (write_static loops) — no defect.
4. Error surfacing to JS is structurally sound (SystemError → exception chain) — the failure is downstream in state recovery (P-002-A), not in propagation.

**Cross-links updated**: F-001 (correctness-first), P-008 (ENOSPC matrix required in validation). New explicit requirement for Q-003 harness: fault injection must include write-fault-level simulation for SIGBUS-class validation where feasible (or tmpfs-full integration tests).

## Validation gaps (honest assessment)
- SIGBUS behavior on APFS specifically: POSIX specifies SIGBUS for mmap writes exceeding allocatable space; APFS-specific behavior not dynamically verified in this audit (requires disk-full test rig — small tmpfs/APFS volume). Static analysis verdict stands on POSIX semantics + absence of handlers. Dynamic verification folded into P-008/F-001 validation plans.
