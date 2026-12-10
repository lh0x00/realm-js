# PHASED IMPLEMENTATION ROADMAP

Phases are dependency-driven, not time-driven. A task enters a phase when its dependencies complete.
Wave structure in DEPENDENCIES.md §4 is the operational parallel view; phases here are the logical gates.

## Phase 00 — Discovery & Baseline
**Exit gate**: fork builds all platforms · baseline-v1 locked (≥3 platforms) · crash harness green on unmodified fork · instrumentation live.
| Task | Content |
|---|---|
| Q-001 | fork + build matrix |
| Q-002 | benchmark harness + baseline-v1 |
| Q-003 | crash-consistency harness |
| O-001 | commit-path tracing instrumentation |
| P-006 | FIXME sweep (cheap, informs Phase 01 scope) |

## Phase 01 — Correctness & Reliability
**Exit gate**: encryption ordering fixed + proven by injection; failure-semantics documented; zero known correctness defects in strict-durability path.
| Task | Content |
|---|---|
| G-001 | IV/ciphertext ordering barrier (P0) |
| P-002 | sync-failure propagation audit |
| P-003 | disk-full/partial-write audit |
| P-004 | Windows compaction crash-safety |
| P-005 | directory-durability audit |

## Phase 02 — Existing Capability Utilization
**Exit gate**: writeAsync shipped with strict-durability semantics verified; watermark available; JS-thread commit blocking eliminated.
| Task | Content |
|---|---|
| B-002 | async machinery edge-case audit |
| B-001 | writeAsync exposure — flagship task |
| B-003 | durability watermark |
| J-004 | JS-thread blocking audit beyond commits |
| B-005 | coalescing ergonomics (docs-first) |
| B-004 | adaptive batching investigation |

## Phase 03 — Storage & Synchronization Efficiency
**Exit gate**: v2 protocol validated on all platforms with crash-matrix green; encrypted sync dedup landed; flush-count reduction trace-verified per platform.
| Task | Content |
|---|---|
| C-001 | protocol v2 scaffolding |
| C-002 | Apple minimal sync protocol |
| C-003 | Linux/Android minimal sync protocol |
| C-006 | encrypted fsync dedup |
| C-004 | Windows flush coalescing |
| C-005 | fdatasync evaluation |
| F-001 | preallocation evaluation |
| E-002 | dirty-range tracking (gated) |
| G-002 | hardware AES |
| F-002 | cross-filesystem matrix |

## Phase 04 — Transaction & Concurrency Efficiency
**Exit gate**: lock/contention evidence published; justified optimizations implemented or domain closed with data.
| Task | Content |
|---|---|
| K-001 | write-lock characterization |
| K-002 | notifier wakeup efficiency |
| K-003 | QoS/priority audit |
| D-003 | version pinning analysis |
| (spawns) | concurrency optimizations only if K-001 justifies |

## Phase 05 — Query, Memory & Binding Efficiency
**Exit gate**: cost models published for query/allocation/boundary; material hotspots addressed or justified.
| Task | Content |
|---|---|
| H-001 | query baseline + hotspots |
| I-001 | allocation profiling baseline |
| J-001 | boundary-overhead cost model |
| E-001 | window geometry characterization |
| E-003 | mmap vs pread comparison |
| H-002/H-003 | derived query work |
| J-002/J-003 | derived binding work |
| I-002 | SIMD audit |
| H-004 | live-results granularity |
| D-001 | write-amplification quantification |
| D-002 | fragmentation/reclamation |

## Phase 06 — Reactive Processing & Lifecycle
**Exit gate**: notification scaling documented; lifecycle edge cases closed.
| Task | Content |
|---|---|
| L-001 | notification baseline |
| L-002 | coalescing audit |
| M-001 | open/migration latency |
| M-002 | suspension/background audit |
| E-004 | memory-pressure behavior |
| D-004 | compaction heuristics |

## Phase 07 — Advanced Storage Research
**Exit gate**: explicit go/no-go verdicts with evidence. No implementation in this phase.
| Task | Content |
|---|---|
| D-005 | append-only commit-record feasibility |
| Q-005 | realistic workload validation (retro-check earlier decisions) |
| N-001/N-002 | build optimization closures |

## Phase 08 — Integration & Final Verification
| Task | Content |
|---|---|
| V-001 | final integration + full-matrix verification + baseline comparison |
| Q-004 | regression pipeline operational as permanent gate |

---

## QUICK-WIN SHORTLIST (high value / low complexity / low risk)

1. **B-001 writeAsync** — highest total value in backlog; machinery exists; binding-only. Not "low complexity" but lowest risk-per-value by far.
2. **C-006 encrypted fsync dedup** — mechanism certain, small diff, big encrypted-commit win (after G-001).
3. **G-002 hardware AES** — if investigation confirms, intrinsics implementation is well-understood engineering with large production payoff.
4. **P-006 FIXME sweep** — days-scale, surfaces hidden correctness work early.
5. **Q-004 regression pipeline** — small tooling, permanent protection.
6. **N-001 LTO audit** — potentially free performance for build-flag work only.

## CORRECTNESS-CRITICAL SHORTLIST (never shortcut these)

1. **G-001** — live production corruption class. P0.
2. **P-002/P-003** — unaudited failure semantics; silent-corruption potential unknown until audited.
3. **C-002/C-003/C-004/C-006** — performance tasks touching sync protocol: correctness gates (crash matrix, ordering-point invariants) are NON-NEGOTIABLE; benchmarks alone never sufficient.
4. **B-001** — promise-resolution ordering is a correctness property, not a performance property.
5. **P-004** — Windows compaction.

## DOMAIN COVERAGE CHECKLIST (directive domains A–Q — disposition of every area)

| Domain | Disposition |
|---|---|
| A Architecture/execution model | Covered indirectly: B-001/B-002 (commit execution paths), K-001 (coordination), D-001 (execution cost). No standalone architecture-rewrite tasks — deliberate per "minimal complexity before architectural expansion". |
| B Transactions/commit protocol | B-001..B-005 + K-001 + D-005 |
| C Filesystem sync/persistence | C-001..C-006 + P-005 |
| D Storage engine | D-001..D-005 + F-001 |
| E mmap/VM | E-001..E-004 |
| F OS/filesystem optimization | F-001, F-002 + platform branches of C-tasks |
| G Encryption/integrity | G-001, G-002, C-006, P-002/P-003 overlap |
| H Query/indexing | H-001..H-004 — investigation-first (unresearched domain) |
| I Memory/CPU | I-001, I-002 + embedded in J/H measurement tasks |
| J Bindings/JS APIs | J-001..J-004 + B-001 |
| K Concurrency/scheduling | K-001..K-003 |
| L Notifications/reactive | L-001, L-002 + H-004 overlap |
| M Lifecycle | M-001, M-002 + D-004 |
| N Build/distribution | N-001, N-002 |
| O Observability | O-001 + instrumentation embedded in measurement tasks + B-003 |
| P Correctness/reliability | P-002..P-006 + G-001 + correctness constraints in every storage task + Q-003 |
| Q Benchmarking/regression | Q-001..Q-005 + V-001 |

**Explicitly rejected/absent and why**:
- No WAL implementation task: research-only via D-005 with measurement gate (format change prohibited unless justified).
- No io_uring/async-io rewrite: architectural expansion without evidence; revisit only if D-005 verdict demands.
- No custom page cache: mmap architecture is load-bearing; E-003 informs but replacement is out of scope.
- No durability-relaxation tiers: user constraint — strict durability mandatory.
- No speculative micro-optimizations (branch hints, allocator replacement) without profiling evidence from I-001/H-001.
- No sync-protocol work beyond documented kernel semantics — no guessing at closed-source internals.

## PHASE-INDEPENDENT STANDING RULES

1. Every merge after Q-004 exists must pass regression gates.
2. Every sync-path change must cite crash-matrix evidence.
3. Every performance claim must cite baseline-v1-comparable measurement.
4. Investigation tasks closing with "no action justified" are successes — record verdicts in BACKLOG.md status with one-line reason.
