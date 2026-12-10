# RealmDB Engineering Improvement Backlog — Canonical Source of Truth

**Status**: Baseline established 2025-12-09 · Research complete · Execution not yet started
**Scope**: realm-js monorepo + realm-core fork (pinned `cccb3ca9e26ec452a29f2f0d4050d1e38b8a3d43` = v14.14.0)
**Constraints**: all platforms (macOS/iOS/Android/Linux/Windows) · encryption used in production · fork of realm-core authorized · **strict durability mandatory** (acknowledged writes must be durable — grouped async commits qualify because completion callbacks fire strictly after disk sync)

## How to use this backlog

| File | Contents |
|---|---|
| `README.md` (this file) | Executive summary, distributions, shortlists, usage rules |
| `BACKLOG.md` | **The canonical task inventory** — every task in full structure, organized by domain |
| `DEPENDENCIES.md` | Dependency graph, critical path, parallel execution plan, conflict matrix |
| `ROADMAP.md` | Phase organization (00–08), quick-win shortlist, correctness-critical shortlist, domain coverage checklist |
| `VALIDATION.md` | Execution lifecycle gates, acceptance framework, benchmark/instrumentation plan, cross-platform validation matrix, regression protection, completion rules, agent coordination rules |
| `RISKS.md` | Risk register |

**Rules**: (1) Task IDs are stable — never renumber; retired tasks are marked Rejected with reason, never deleted. (2) Status lives only in BACKLOG.md. (3) New discoveries are added here, not in agent-local lists. (4) Research evidence lives in `../research/storage-durability/` — tasks cite it, never copy it. (5) The older `research/storage-durability/09-implementation-plan.md` and `10-checklist.md` are superseded by this backlog; their content is folded into tasks G-001, C-001..C-006, B-001..B-005, Q-001..Q-003.

## Executive summary

- **Total tasks**: 55
- **By priority**: P0 = 4 · P1 = 20 · P2 = 23 · P3 = 8
- **By type**: correctness fix 2 · investigation 24 · performance optimization 8 · infrastructure/benchmarking 7 · API improvement 3 · research 3 · regression/validation embedded in every task · documentation embedded in DoD
- **By phase**: Phase 00 = 5 · Phase 01 = 5 · Phase 02 = 6 · Phase 03 = 10 · Phase 04 = 4 · Phase 05 = 13 · Phase 06 = 6 · Phase 07 = 4 · Phase 08 = 2

### Verified optimization opportunities (evidence in hand)

1. **G-001 (P0 correctness)**: Encrypted commits write IV table then ciphertext with **no ordering barrier** — power-loss reorder makes pages unrecoverable. FIXME admitted in source (`encrypted_file_mapping.cpp`). Live production exposure.
2. **B-001 (P1 performance)**: Async grouped-commit machinery exists and is production-proven in object-store (batch ≤20 commits/sync round, completion callbacks fire **after** durability — strict-compatible) but is **not exposed** in realm-js. Highest ROI in the entire backlog: binding-only change, expected 10–20× small-commit throughput + elimination of JS-thread blocking on commit.
3. **C-002/C-003 (P1 performance)**: Measured redundant synchronization — small commit 256µs → 57µs on macOS (4.5×) with identical durability contract, proven by residual-fsync-after-barrier = 0µs experiment. Linux pays N+2 flush rounds per commit (msync-per-window is a full fdatasync-equivalent on Linux — corrected misconception).
4. **G-002 (P1 performance, NEW finding)**: realm-core AES encryption is **pure software** — no AES-NI, no ARMv8 crypto extensions. Hardware AES is typically 5–25× faster; encryption is confirmed production-critical.
5. **C-006 (P1 performance)**: Encrypted commits fsync once per mmap window on the same fd — dedup to one fsync per file per commit round.

### Highest-value investigation targets (evidence incomplete, potential large)

- **H-001/I-001/J-001**: No baseline exists for query, allocation, or JSI-boundary costs — three P1 characterization tasks gate all optimization in those domains.
- **K-001**: Write-lock hold time during commit bounds all write concurrency; unmeasured.
- **L-001**: Notification pipeline cost scaling with listener count; unmeasured.
- **E-001**: mmap window geometry (16 windows, mobile 1MB) never validated against fault-rate evidence.

### Critical correctness concerns

1. **G-001** — encryption write-ordering defect (P0, verified).
2. **P-002** — sync-failure error propagation mid-commit unaudited.
3. **P-003** — disk-full/partial-write behavior unaudited.
4. **P-004** — `DB::compact()` documented in-source as not crash-safe on Windows (db.cpp:1587).

### Foundational dependencies (gate everything)

Q-001 (fork+builds) → Q-002 (benchmark baseline) → Q-003 (crash harness) — nothing merges without these. See DEPENDENCIES.md critical path.

### Recommended execution order (summary)

Wave 0: Q-001 ∥ Q-002 ∥ O-001 → Wave 1: G-001 ∥ Q-003 ∥ H-001 ∥ J-001 ∥ K-001 ∥ L-001 ∥ E-001 ∥ I-001 (investigations parallel) → Wave 2: C-001..C-003 ∥ B-001/B-002 ∥ C-006 ∥ G-002 → Wave 3+: measurement-gated remainder. Full detail in ROADMAP.md.

## Task status board legend

`Pending` = not ready (deps open) · `Ready` = unblocked, spec complete · `In Progress` · `Blocked` (reason required) · `In Review` · `Verified` (validation passed, not yet integrated) · `Completed` (full DoD met) · `Rejected` (with verdict — counts as successful completion of investigation)
