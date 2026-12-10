# DEPENDENCY GRAPH, CRITICAL PATH & PARALLEL EXECUTION PLAN

## 1. Dependency graph (blocking edges only — "A → B" means A must complete before B starts)

```
FOUNDATION TIER
Q-001 (fork+builds) ──► everything touching core
Q-002 (baseline)  ──► all performance acceptance gates
Q-003 (crash harness) ──► all sync/encryption validation gates
O-001 (tracing) ──► C-002, C-003, C-004, C-006, K-001, D-001

CORRECTNESS TIER
Q-001 ──► G-001 ──► C-006            (same file: encrypted_file_mapping.cpp; sequence mandatory)
Q-003 ──► G-001 validation (proof-of-fix; implementation may start earlier)
G-001 ──► G-002 (same file, land ordering fix first)

SYNC PROTOCOL TIER
C-001 (flag scaffolding) ──► C-002 (apple) ──► C-005 (fdatasync eval, after C-003 actually)
C-001 ──► C-003 (linux/android) ──► C-005
C-001 ──► C-004 (windows)
C-002+C-003+C-006 measurements ──► E-002 gate (dirty-range tracking)
C-003 ──► F-001 (preallocation eval — measures residual journal costs after pipelining)

TRANSACTION TIER
Q-001 ──► B-002 (audit) ──► B-001 (writeAsync binding) ──► B-003 (watermark)
Q-002 ──► B-001 acceptance
B-001 ──► B-004 (adaptive batching — needs production-shaped measurement)
B-001 ──► B-005 (coalescing ergonomics)
B-001 ──► K-003 (QoS audit becomes relevant)

INVESTIGATION TIER (all depend only on Q-002 pattern or nothing)
Q-002 ──► D-001, D-002, D-003, E-001, E-003, H-001, I-001, K-001, L-001, M-001
(repo access only) ──► J-001, J-004, P-002, P-003, P-005, P-006, K-002, M-002, E-004
Q-001 ──► N-001; Q-002 ──► N-001 measurement

DERIVED TIER (gated on investigation evidence)
H-001 ──► H-002, H-003, (H-004 also needs L-001)
J-001 ──► J-002, J-003
I-001+H-001 ──► I-002
L-001 ──► L-002
D-002+D-003 ──► D-004 (+P-004 for Windows)
D-001+E-001+C-tasks ──► E-002
K-001 ──► (spawns concurrency optimizations if justified — none pre-created)
L-001 ──► H-004

ADVANCED/RESEARCH TIER
C-002+C-003+C-006+D-001+Q-005 ──► D-005 (commit-record feasibility — explicit measurement gate)
Q-002+C-002/003/004 ──► F-002 (cross-filesystem matrix)

TERMINAL TIER
all P0/P1 implementations ──► V-001 (final integration)
Q-002 ──► Q-004 (regression pipeline) ──► gates every merge after it exists
Q-002 ──► Q-005 (realistic workloads) ──► retroactively validates prior acceptance decisions
```

## 2. Shared-component conflict matrix (agents must not concurrently edit)

| Component | Tasks touching it | Rule |
|---|---|---|
| `encrypted_file_mapping.cpp` | G-001, G-002, C-006, P-002(audit-only), P-006(audit-only) | strictly sequential for implementation: G-001 → C-006 ∥ G-002 (different layer) — audits anytime read-only |
| `group_writer.cpp/hpp` | C-001, C-002, C-003, C-004, C-006, D-001(instr), E-002 | single owner per phase; C-001 lands first, then parallel platform branches in separate `#if` regions |
| `file.cpp/file_mapper.cpp` | C-002/003/004/005, E-001(measure), F-001 | platform branches parallel-safe; shared helpers sequential |
| `shared_realm.cpp` | B-001, B-002, K-001(instr), B-004 | B-002 audit → B-001 single implementer |
| binding templates/spec | B-001, B-003, J-002, J-003 | sequential within binding workstream |
| `alloc_slab.cpp/hpp` | F-001, D-001/D-002(instr) | implementation single-owner |
| benchmark harness | ALL measurement tasks | additive-only rule: new workloads append, never mutate committed baselines |
| PATCHES/ docs | all core patches | one file per patch, append-only changelog |

## 3. Critical path (longest dependency chain — determines minimum calendar)

```
Q-001 → Q-002(baseline) → C-001 → C-002/C-003 implementation → device validation
      → crash-matrix validation → E-002/D-005 measurement gates → V-001
```
Parallel rescuing: B-001 chain (B-002→B-001→validation) is near-critical but disjoint — run concurrently from day one. Critical-path compression lever: Q-001/Q-002/Q-003 must be fast-tracked; every day of foundation delay delays everything.

## 4. Parallel execution plan (by wave)

**WAVE 0 — foundation (agents: 2-3)**
- Agent-INFRA: Q-001 → Q-002 skeleton → baseline-v1 lock
- Agent-OBS: O-001 instrumentation (needs Q-001 only)
- Agent-CRASH: Q-003 harness (needs Q-001 only)
- Meanwhile zero-dependency audits start immediately: P-002, P-003, P-005, P-006, J-004, M-002 (read-only, any agent)

**WAVE 1 — correctness + mass parallel investigation (agents: 4-6)**
- Agent-CORE-1: G-001 (implementation can start once fork exists; validation when Q-003 ready)
- Agent-INVEST-1: H-001 + I-001 (query/allocation baselines)
- Agent-INVEST-2: J-001 + L-001 (binding/notification baselines)
- Agent-INVEST-3: K-001 + E-001 + D-001/D-002/D-003 (concurrency/mmap/storage measurements)
- Agent-TXN: B-002 audit → B-001 implementation start
- Agent-G: G-002 investigation (crypto measurement) after G-001 lands

**WAVE 2 — sync protocol + writeAsync completion (agents: 3-4)**
- Agent-CORE-1: C-001 then C-002 (apple)
- Agent-CORE-2: C-003 (linux/android) — parallel platform branch
- Agent-CORE-3: C-006 then C-004/C-005
- Agent-TXN: B-001 completion + validation; then B-003

**WAVE 3 — measurement-gated derivatives (agents: 2-4)**
- Verdict-driven: E-002, F-001, H-002/003, J-002/003, L-002, D-004, K-002 implementations (only those passing measurement gates)
- F-002 device matrix; M-001/N-001 closures

**WAVE 4 — advanced + terminal**
- D-005 research (background, can start earlier part-time)
- V-001 final integration

## 5. Serialization hazards to avoid

1. Never allow two agents to implement competing sync dedup designs — C-006 owns flush restructure exclusively.
2. Investigation tasks are read-only + additive-instrumentation only; they must not land behavioral changes.
3. Q-005 realistic workloads may invalidate earlier microbenchmark-based acceptance — rerun affected acceptances, do not silently keep stale results.
4. Baseline comparisons must always cite baseline-v1 environment metadata; cross-device comparisons are invalid.
