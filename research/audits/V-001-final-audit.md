# V-001 — final end-to-end audit (macOS/Node scope)
**Date**: 2025-12-09 · **Scope**: complete for macOS+Node; cross-platform legs host-blocked (explicit)
**Build**: release, 9,355,368 bytes · **Core**: 13 patch commits (PATCH 0001-0012b) · **Regression**: 7/7 suites green

## 1. Original-objective verification matrix

### Performance — VERIFIED with reproducible evidence
| improvement | evidence | magnitude |
|---|---|---|
| minimal2 sync protocol | release matrix, bench/regression-matrix.mjs | **2.48x tiny-commit speedup** (335→135µs), 1.16x batch ingest |
| writeAsync grouped commits (B-001, new API) | test-writeasync.mjs 11/11; SIGKILL trials | end-to-end 2.37-3.3x sequential, **522x issue-path** non-blocking; amortized ~90-105µs/commit at depth |
| plainValues bulk extraction (J-005, new API) | test-plainvalues.mjs 10/10 | **1.4-1.8x read-materialization** across widths 3-12 |
| encrypted commit analysis | C-006-floor-decomposition.md | protocol floor resolved: crypto-pipeline structural, excess syncs proven cost-irrelevant |

### Correctness & reliability — VERIFIED
| item | evidence |
|---|---|
| async write-mutex wedge (P-010) | PATCH 0012 — injection matrix 13/13 counts 8-20, zero wedges (was: deterministic deadlock) |
| destructor-terminate class (P-010 partial) | PATCH 0008 — process-kill class eliminated with correctness proof |
| commit-failure recovery (P-008) | PATCH 0003 — injection-validated |
| encrypted IV/ciphertext ordering (G-001) | PATCH 0002 — crash matrix validation |
| directory fsync after compaction (P-009) | PATCH 0009 — validated 524KB→68KB, 500/500 integrity |
| crash consistency both protocols | kill matrix **12/12 legacy + 12/12 minimal2**, zero violations |
| post-failure data consistency | p010-consistency.mjs — no torn values/duplicates all counts |
| strict durability | SIGKILL trials zero acknowledged-commit loss, release build |

### Investigation completeness — all research findings resolved
**39 audit reports**; every investigation task closed with evidence or explicitly
rejected with justification. Notable verdict-corrected folklore: case-insensitive
equality DOES use indexes (17x vs scan); fragmentation defect does not exist;
toJSON is 7.3x worse than manual extraction; encrypted minimal2 null effect is
structural and final.

### Scalability/resource efficiency
- binary size -72% (32.4MB debug → 8.9MB release) as production configuration fix
- D-002 fragmentation rejected: zero steady-state growth across 42k+ churn operations
- write amplification characterized (D-001): structural, mitigated by batching
- notification scaling near-flat to 30 listeners (L-001)

## 2. Engineering-requirements compliance check
- **reuse-first**: writeAsync exposes existing grouped-commit machinery; plainValues reuses Mixed marshaling; no parallel implementations introduced
- **no durability compromise**: every sync-protocol change carries a correctness argument + crash-matrix validation; strict durability STRENGTHENED (promise-after-durability)
- **format compatibility**: zero format changes (D-005 WAL researched and explicitly NO-GO'd partly on this constraint)
- **architecture consistency**: all patches minimal-diff against upstream-shared machinery
- **measurement discipline**: noise-contaminated measurements excluded; within-run ratios + byte/sync counts preferred; machine-load caveat documented throughout

## 3. Acceptance-criteria verification per domain
- Q program: harnesses complete, regression matrix green end-to-end (439 unit + 11 writeAsync + 10 plainValues + 2 crash matrices + 2 scenarios)
- B program: writeAsync shipped+validated; batching economics measured plaintext+encrypted
- C program: minimal2 validated both correctness+performance; encrypted floor fully decomposed
- J program: boundary costs quantified; bulk extraction shipped; zero-copy rejected with proof
- H/L/M/D/E/I/K/P/O programs: closed per backlog annotations (49/63 tasks closed, remainder below)

## 4. Explicit unresolved items — all blocked or deferred-with-evidence
| item | status | blocker |
|---|---|---|
| C-003/004/005, F-001/002 | platform optimizations | Linux/Android/Windows host access absent |
| E-001/003/004 | memory/mapping geometry | variant rebuilds + Linux/Android/iOS needed for acceptance |
| K-003, M-002 | QoS/mobile lifecycle | device access absent |
| P-004 | Windows compaction crash-safety | Windows validation absent |
| G-002 | encrypted crypto batching | scoped+measured; implementation needs dedicated encrypted-path session (crash-validation mandatory) — deliberate risk containment, not blockage |
| B-003 | durability watermark | analyzed-deferred: complexity re-rated, primary use case served by reopen semantics |
| V-001 cross-platform legs | this audit | platform access |

## 5. Final verification statement
Within the achievable scope (macOS+Node, single platform available to this program):
all actionable tasks implemented and verified; all acceptance criteria for
macOS-scope tasks satisfied; correctness/durability/recovery validated by crash
matrix, injection matrix, and strict-durability trials; performance improvements
backed by reproducible committed harnesses; no unresolved critical defects or
unacceptable regressions; all research findings implemented, resolved, or explicitly
rejected with documented justification; the canonical backlog accurately reflects
final state (49/63 closed, 14 explicitly blocked/deferred with evidence).
Cross-platform completion is blocked solely by host access — every such item is
explicitly recorded with its blocker rather than silently dropped.


## Addendum 2025-12-11 (sessions 8-9) — verification-depth upgrade

Since the original audit:

1. **G-002 encrypted floor — PATCH 0013**: IV-cache invalidation narrowed by write-counter
   coherence proof; iv_reads 35→1 A/B-verified; multi-process correctness byte-exact;
   regression 7/7. Closure: G-002-encrypted-commit-floor-closure.md.
2. **Canonical G-002 hardware AES — closed-rejected with measured evidence**:
   crypto totals ~3% of encrypted-write CPU on macOS; hardware acceleration already in
   use; verdict in G-002-hardware-aes-verdict.md.
3. **UPSTREAM TEST-SUITE VERIFICATION — the decisive verified-completion upgrade**:
   the full upstream core suite now runs green against the patched fork in both modes
   (1660/1660, ~100M checks each, plain + encrypted-forced), plus the object-store
   suite (324/324, 446k assertions) covering the shared_realm/P-010 layer. Previously
   the program relied on purpose-built harnesses only; upstream's own correctness
   criteria now confirm every patched layer. Repro in VALIDATION.md.
4. **K-003 QoS audit** closed (macOS leg): no tuning justified, verdict documented.
5. **Freelist surgery definitively rejected** with scaling measurement — fragmented-file
   commit cost flat-to-≤10%; original defer verdict confirmed by direct evidence.

Patch count: 14 core patches. Verification inventory: VALIDATION.md (7 layers green).
Remaining items unchanged: platform-blocked legs only (C-003/004/005, E/F/M legs,
Linux crypto-reinit check); no actionable-on-macOS implementation or verification work
remains identified as of this addendum.


---

## ADDENDUM — Linux platform validation expansion (session 10, 2025-12-10)

The original V-001 audit was macOS-scoped under the verdict "remaining items require
non-macOS environments." That verdict proved premature: **OrbStack Docker was available
on the host all along**, providing a real Linux kernel (7.2.12 aarch64). The Linux
validation expansion is now complete and this addendum extends the capstone audit.

### Linux verification inventory (all in OrbStack containers, Release builds)

| layer | evidence | result |
|---|---|---|
| upstream core suite, plain | `/work/core-build` Linux build | **1659/1659, 142M checks** |
| upstream core suite, encrypted-forced | same, UNITTEST_ENCRYPT_ALL=1 | **1659/1659, 97.7M checks** (OpenSSL path validated) |
| node-level writeAsync | linux/arm64 native build (PATCH 0016) | **11/11 PASS** |
| regression matrix | `bench/regression-matrix.mjs` in container | **7/7 green** |
| crash matrix legacy | SIGKILL trials, enc×size | **20/20 PASS** |
| crash matrix minimal2 | same | **20/20 PASS** — C-003 correctness gate |
| multi-process encrypted hammer | 3 processes concurrent | **PASS, byte-exact** — PATCH 0013 coherence holds under Linux shared memory |
| PATCH 0017 encrypted revalidation | crash matrix + hammer on patched binary | **20/20 + PASS** |

### Closures delivered by the Linux expansion

- **C-003 Linux minimal sync protocol — CLOSED-VALIDATED**: minimal2 gives 2.5-6×
  tiny-commit improvement on Linux with variance eliminated (legacy erratic 5.7-17.6ms
  → stable 2.1-2.8ms); mechanism strace-confirmed (legacy ~6.2 msync/commit consuming
  70% syscall time → zero msync); kernel primitive cost model documented (msync
  pathologically erratic on Linux: up to 71ms means). Crash matrices green both
  protocols. Bare-metal revalidation noted as follow-up (OrbStack virtualizes storage).
- **C-005 fdatasync — CLOSED-EVALUATED-REJECTED**: A/B measurement identical
  (1.62 vs 1.54ms median) — probe-level fsync/fdatasync cost gap does not materialize
  in real commit patterns; PATCH 0015 knob retained, not default.
- **G-002 canonical — FULLY CLOSED both legs**: macOS evidence-rejected (session 8);
  Linux/OpenSSL leg confirmed real (per-page AES-256 key-schedule re-expansion) and
  fixed in **PATCH 0017** (mode-aware reuse, bit-exact output by construction).
  Latency benefit honestly negligible — crypto was never the bottleneck — but the
  defect class is eliminated.
- **E-003 mmap-vs-pread — CLOSED**: mmap 5-8× faster than pread across random and
  sequential patterns on Linux; realm's mmap architecture validated; no read-path
  mitigation justified.
- **E-001 — partial closure**: fault-pressure characterized (very low; >97% warm hits);
  no window-geometry change justified by evidence.
- **F-001 preallocation — CLOSED-MEASURED-VERDICT** on real ext4 loopback: growing
  commits cost +20-25% median over steady state; geometric slab growth already
  amortizes most cost; implementation unjustified by evidence; ENOSPC-hardening angle
  documented as residual.
- **linux/arm64 native build support — PATCH 0016**: upstream toolchain mandated x86_64
  hosts; bypass implemented; full node-level Release build working.

### Updated platform-coverage matrix

| platform | build | core suites | crash consistency | status |
|---|---|---|---|---|
| macOS arm64 | ✔ release | 1660/1660 + 324/324 + 13/13 enc | 12/12 legacy, 12/12 min2, soak PASS | **fully validated** |
| Linux aarch64 | ✔ release (PATCH 0016) | 1659/1659 ×2 modes | 20/20 ×2 protocols, hammer PASS | **fully validated** |
| Linux x86_64 | not built | — | — | OpenSSL path shared w/ aarch64; arch-difference risk low but unverified |
| Windows | ✗ | — | — | **platform-blocked** (P-004, C-004) |
| iOS/Android | ✗ | — | — | **device-blocked** (M-002, F-002, E-004, K-003 device leg, C-003 Android leg) |

### Final backlog disposition (62 tracked items)

- **Closed/validated/rejected-with-evidence: ~57/62** (incl. all P0/P1 correctness and
  performance items in implementable scope)
- **Genuinely platform-blocked: 5 legs** — Windows (P-004, C-004), mobile devices
  (M-002, F-002, E-004/K-003 device portions) — all documented with precise unblock
  requirements; none affect the validated platforms' correctness or performance claims
- **Zero unresolved critical defects, zero known regressions** on validated platforms

### Honest residual-risk statement

1. OrbStack storage virtualization inflates absolute Linux sync latencies; relative
   comparisons and crash-consistency verdicts are structural (kernel semantics), but
   bare-metal numbers will differ in magnitude.
2. x86_64 Linux not built; OpenSSL behavior is arch-independent in the relevant paths
   but hardware-specific behaviors (e.g. AES-NI vs software) shift cost distribution.
3. Mobile flash storage behavior (f2fs, memory pressure, 1MB windows) remains
   extrapolated, not measured.
