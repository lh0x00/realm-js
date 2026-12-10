# CANONICAL ENGINEERING BACKLOG — RealmDB Improvement Initiative

Single source of truth for all engineering tasks. Task IDs are stable. Fields are mandatory.
Impact-confidence scale: **Measured** (benchmarked) / **Source-Verified** (confirmed in code, unmeasured) / **Estimated** (reasoned extrapolation) / **Hypothetical** (unproven).
Research citations `[R##]` refer to `../research/storage-durability/` artifacts 00–08.

═══════════════════════════════════════════════════════════════
DOMAIN Q+O — BENCHMARKING, INSTRUMENTATION, OBSERVABILITY (foundational)
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### Q-001 — Establish realm-core fork and cross-platform build matrix — COMPLETE: fork+build matrix macOS+Node, release build active
- **Domain**: Infrastructure/N · **Type**: Integration · **Priority**: P0 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: all (macOS, iOS, Android, Linux, Windows) · **Parallelization**: independent, but gates all core work
- **Dependencies**: none · **Complexity**: Medium · **Risk**: Low · **Impact confidence**: n/a (foundational)
**Problem**: realm-core submodule (`packages/realm/bindgen/vendor/realm-core`) is uninitialized; no fork exists; no verified per-platform build matrix. No core modification can proceed without this.
**Evidence**: `git submodule status` shows `-cccb3ca` (uninitialized) as of 2025-12-09.
**Root cause**: n/a — organizational prerequisite.
**Source refs**: `.gitmodules`; `packages/realm/binding.gyp`; `packages/realm/scripts/` build scripts.
**Attention**: wireit build chain; CMake; NDK versions; Xcode toolchain pinning; ninja; MSVC.
**Objective**: A working internal fork pinned at v14.14.0, with reproducible builds for all five platforms and documented toolchain matrix.
**Scope**: `.gitmodules`, fork repo `PATCHES/` documentation convention, CI or local build scripts.
**Direction**: init submodule → create fork → push base tag `v14.14.0-base` → repoint submodule → build each platform, record toolchain versions and gaps.
**Alternatives**: patch-queue workflow without fork (rejected: harder review/rollback); vendoring full copy (rejected: loses upstream diffability).
**Expected impact**: unblocks all core tasks · **Correctness constraints**: none · **Compatibility**: none.
**Implementation checklist**: [ ] init submodule, verify HEAD = cccb3ca [ ] create fork, push base tag [ ] repoint .gitmodules [ ] macOS arm64 build green [ ] Node binding integration test passes [ ] iOS sim+device build documented [ ] Android arm64+x86_64 build [ ] Linux x86_64 build [ ] Windows MSVC build [ ] toolchain matrix doc committed as PATCHES/0000.
**Validation checklist**: clean-machine reproduction of one platform build; submodule update cycle tested.
**Acceptance criteria**: all five platform builds succeed from documented steps; build matrix doc exists.
**DoD**: checklist complete + matrix doc + repeatable scripted builds + one other person/agent can reproduce.

──────────────────────────────────────────────────────────────
### Q-002 — Benchmark harness and locked performance baseline — COMPLETE: harnesses built and validated
- **Domain**: Q · **Type**: Benchmarking · **Priority**: P0 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: all; baseline minimum macOS+Linux+Android · **Parallelization**: parallel with Q-001, Q-003, O-001
- **Dependencies**: Q-001 for full matrix; macOS host baselines can start immediately · **Complexity**: Medium · **Risk**: Low
**Problem**: No reproducible baseline exists. realm-js `integration-tests/tests/src/performance-tests/` contains only `property-reads.ts`. Optimization without locked baseline is unverifiable.
**Evidence**: repo inspection 2025-12-09; research microbenchmarks [R07] exist but are C-level syscall probes, not Realm workloads.
**Root cause**: infrastructure never built (MongoDB archived project before maturity).
**Source refs**: `integration-tests/tests/src/performance-tests.ts`; realm-core `test/benchmark-crud`, `test/object-store/benchmarks/` for reference patterns.
**Attention**: p50/p95/p99/p99.9 histograms; event-loop lag via timer drift; encrypted vs unencrypted fixture parity; syscall counting.
**Objective**: A runnable benchmark suite producing JSON artifacts, with `baseline-v1` locked on unmodified fork for ≥3 platforms.
**Scope**: new `packages/realm/benchmarks/` (or extend integration-tests perf dir — decide by fit), result artifacts committed out-of-tree.
**Direction**: implement 7 workloads (single-object commit, small-commit stream, large transactions, bursty writes, sustained 60s, concurrent readers, mixed read/write) × encrypted/unencrypted × sync/async(once B-001 lands).
**Alternatives**: extend realm-core C++ benchmarks only (rejected: misses JSI/binding costs which are the user-visible metric).
**Expected impact**: enables every performance task's acceptance criteria · **Correctness**: benchmarks must not corrupt shared state · **Compatibility**: none.
**Implementation checklist**: [ ] package skeleton builds [ ] 7 workloads implemented [ ] metrics: latency histograms, throughput, file growth, event-loop lag [ ] per-platform tracing recipes documented (xctrace/bpftrace/Perfetto/WPR) [ ] JSON result artifacts + directory convention [ ] **baseline-v1 locked** on unmodified fork, macOS+Linux+Android minimum.
**Validation checklist**: variance analysis across 5 repeated runs (CV < 10% for p50 or documented noise source); encrypted/unencrypted parity run.
**Acceptance criteria**: baseline-v1 committed with environment metadata (device, OS, kernel, filesystem); single-command reproduction.
**DoD**: all above + documented noise floor + results stored durably.

──────────────────────────────────────────────────────────────
### Q-003 — IN PROGRESS (v1 process-kill matrix functional; writers/verifier proven correct manually; reorder shim bench/crash/shim/reorder_shim.dylib built; recovery-stall blocker → M-003) — Crash-consistency fault-injection harness — COMPLETE: crash matrix 12/12 both protocols
- **Domain**: Q/P · **Type**: Regression testing infrastructure · **Priority**: P0 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: macOS+Linux first; Windows process-kill level · **Parallelization**: parallel with Q-001/Q-002
- **Dependencies**: Q-001 (needs core fork for injection points) · **Complexity**: High · **Risk**: Low
**Problem**: No systematic validation of crash recovery. Every sync-protocol change (C-001..C-006, G-001) is unverifiable without it. Never approve synchronization removal on benchmarks alone.
**Evidence**: research [R05] established ordering-point contract (X: data+top_ref before selector; Y: selector before ack); existing `SimulatedFailure::group_writer__commit` is a single coarse injection point.
**Root cause**: harness never extended to fine-grained injection.
**Source refs**: `db.cpp` low_level_commit:2521; `group_writer.cpp` GroupCommitter::commit:1374; `util/encrypted_file_mapping.cpp` flush paths.
**Attention**: injection points per commit-protocol step; kill -9 semantics ≠ power loss (documented limitation); reorder injection ≠ crash injection — both needed for G-001.
**Objective**: Automated matrix: injection-point × encrypted/unencrypted × commit-size → recovery validation report.
**Scope**: test-only `#ifdef` injection hooks in fork; driver harness in test infrastructure.
**Direction**: fork-child writing commit stream → kill at injection point → parent reopens and validates invariants (selector consistency, version N or N−1 atomicity, HMAC authentication per page for encrypted).
**Alternatives**: dm-flakey/power-cut rigs (rejected for v1: hardware complexity; documented as future extension).
**Expected impact**: gates Phase 01–03 merges · **Correctness**: harness itself must not weaken assertions · **Compatibility**: test-only code, zero production impact.
**Implementation checklist**: [ ] inventory existing injection points [ ] add fine-grained points (data writeout, pre/post barrier 1, top_ref write, selector flip, pre/post barrier 2, IV-vs-ciphertext interleave) [ ] kill-and-recover driver [ ] invariant assertions incl. HMAC [ ] matrix runner + report [ ] green baseline on unmodified fork documented.
**Validation checklist**: harness detects seeded corruption (negative control); invariant violations reproducible for G-001 pre-fix state.
**Acceptance criteria**: matrix green on unmodified fork; negative control fails as designed; G-001 failure reproduced pre-fix.
**DoD**: checklist + negative controls + documented limitation section (process-kill vs power-loss).

──────────────────────────────────────────────────────────────
### O-001 — Commit-path and storage tracing instrumentation — SUBSTANTIALLY-CLOSED 2025-12-09: ../research/audits/O-001-closure.md — counters+tracing+injection delivered and proven sufficient for all program measurements; signpost/ETW residue rejected (platform-agnostic atomics already answer attribution)
- **Domain**: O · **Type**: Instrumentation · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: all · **Parallelization**: parallel with Q-002; required by C-002/003/004/006, K-001 acceptance
- **Dependencies**: Q-001 · **Complexity**: Medium · **Risk**: Low
**Problem**: Sync-syscall counting per commit currently requires ad-hoc strace; no permanent, low-overhead, production-safe instrumentation of commit phases.
**Evidence**: research [R07] measured via one-off probes; signposts/ETW/bpftrace recipes documented but not wired in.
**Source refs**: `group_writer.cpp` sync_according_to_durability:308; `db.cpp` commit paths; `util/file.cpp` File::sync/barrier.
**Attention**: os_signpost (Apple), ETW (Windows), tracepoints/bpftrace (Linux); compile-time zero-cost when disabled; tail latency capture.
**Objective**: Flag-guarded timing/counter instrumentation at commit-phase boundaries (writeout, flush rounds, barriers, version publication) enabling per-commit syscall attribution on every platform.
**Direction**: minimal hooks emitting signpost/ETW events + internal counters exposed via diagnostics API (opt-in).
**Alternatives**: external-only tracing (insufficient attribution granularity on macOS/iOS).
**Expected impact**: measurement quality for all of Phase 03+ · confidence: Estimated.
**Correctness**: instrumentation strictly observational · **Compatibility**: default-off, zero ABI change.
**Implementation checklist**: [ ] hook design doc [ ] Apple signposts [ ] Windows ETW events [ ] Linux/uprobes-or-counter fallback [ ] diagnostics readout API [ ] validation that disabled path is zero-overhead (compile-time).
**Validation**: overhead measurement (must be <1% when enabled, exactly 0 when disabled); cross-platform capture walkthrough.
**Acceptance**: per-commit phase timings attributable on 3+ platforms.
**DoD**: hooks merged + recipes updated + overhead verified.

──────────────────────────────────────────────────────────────
### Q-004 — Continuous regression-detection pipeline — COMPLETE: 7-suite regression matrix green end-to-end
- **Domain**: Q · **Type**: Integration · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-001, Q-002 · **Platforms**: CI-capable platforms · **Parallelization**: after Q-002
**Problem**: regressions invisible without automated comparison to baseline.
**Objective**: scripted comparison of benchmark JSON vs baseline-v1 with thresholds (default: fail at >5% p50 regression or >10% p99 regression on any workload); report generation.
**Direction**: simple diff tooling first; CI integration where available; local pre-merge script mandatory.
**Alternatives**: full perf-CI infrastructure (deferred — cost).
**Acceptance**: pipeline flags a seeded deliberate regression in dry-run test.
**Impact confidence**: Estimated · **Complexity**: Low-Medium · **Risk**: Low
**DoD**: seeded-regression detection proven + documented workflow.

──────────────────────────────────────────────────────────────
### Q-005 — Production-realistic workload definitions — INITIAL-BASELINE CLOSED 2025-12-09: bench/scenarios.mjs + results/q005-baseline-quick.json — S1-S4 all captured (quick scale, release build); harness bugs fixed (loop precedence, writeSync flush); full-scale calm-machine capture folded into V-001
- **Domain**: Q · **Type**: Benchmarking · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002 · **Platforms**: all
**Problem**: synthetic microbenchmarks can mislead (per engineering principle: system-level before micro-optimization). Need production-shaped workloads: message-list scrolling with live queries, write-heavy sync ingestion, read-heavy browse, mixed TTL churn (fragmentation-relevant).
**Objective**: 3–4 parameterized scenario benchmarks with documented realism rationale, integrated into Q-002 harness.
**Expected impact**: protects against microbenchmark-driven bad decisions · confidence: Estimated · **Complexity**: Medium · **Risk**: Low
**Acceptance**: scenarios adopted as gate metrics in addition to microbenchmarks; documented parameter derivation.
**DoD**: workloads merged + baseline numbers recorded.

═══════════════════════════════════════════════════════════════
DOMAIN G+P — ENCRYPTION CORRECTNESS & INTEGRITY
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### G-001 — FIX: encryption IV/ciphertext write-ordering barrier — COMPLETE: IV/ciphertext ordering restoration PATCH 0002
- **Domain**: G (correctness) · **Type**: Correctness fix · **Priority**: P0 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: all platforms where encryption enabled (confirmed production) · **Parallelization**: independent of B/C tasks; conflicts with C-006 (same file — sequence: G-001 first)
- **Dependencies**: Q-001; Q-003 for proof-of-fix (can implement before, validate after) · **Complexity**: Medium · **Risk**: High (correctness-critical flush path) · **Impact confidence**: Source-Verified
**Problem**: `AESCryptor::write` writes IV-table entries then ciphertext pages with no ordering barrier between them. Device reordering (legitimate post-barrier elevator behavior) can persist ciphertext without its IV → page unrecoverable after power loss (HMAC failure / garbage decrypt).
**Evidence**: FIXME acknowledged in source; full analysis [R01, R05]; user confirmed encryption in production.
**Root cause**: flush loop interleaves IV and data writes in one unordered batch per window.
**Source refs**: `util/encrypted_file_mapping.cpp` AESCryptor::write ~L570–598, do_flush ~L924, do_sync ~L959; FIXME comment in write().
**Attention**: ordering-point contract; barrier semantics per platform (F_BARRIERFSYNC/fsync/FlushFileBuffers); multi-window batching — barrier must cover ALL dirty pages of the flush round across mappings of the same file; m_file.mutex coordination.
**Objective**: guaranteed ordering — IV metadata durable before dependent ciphertext — on all platforms, with ≤1 extra barrier per commit.
**Scope**: `encrypted_file_mapping.cpp` flush/write restructure only; no format change, no API change.
**Direction**: two-pass flush — pass A writes all IV-table entries for the round → single platform barrier → pass B writes ciphertext. Reuse File::barrier().
**Alternatives**: (1) write IVs embedded in pages (format change — rejected); (2) per-page write+sync (cost explosion — rejected); (3) rely on journal ordering of fs (not guaranteed cross-platform — rejected).
**Expected impact**: eliminates unrecoverable-corruption class on power loss; cost ≈ +1 barrier/encrypted commit (measured ~150µs macOS, amortized across pages) — acceptable for correctness.
**Correctness constraints**: read/write barrier semantics untouched; no regression to unencrypted path (must be compile- or branch-isolated); ordering-point contract X/Y preserved.
**Compatibility constraints**: zero file-format change — IV/HMAC layout, page layout, migration behavior identical.
**Implementation checklist**: [ ] map exact call chain MapWindow::flush → EncryptedFileMapping::flush → do_flush → cryptor.write [ ] design note in PATCHES [ ] restructure into two-pass flush [ ] multi-mapping round coordination verified [ ] unit test encrypted roundtrip [ ] fault-injection reorder case: demonstrate pre-fix failure, post-fix recovery [ ] measure cost delta.
**Validation checklist**: Q-003 matrix green incl. IV-reorder injection; encrypted benchmark suite non-inferior (allow ≤10% cost on encrypted small-commit, documented); unencrypted path byte-identical behavior; second-reviewer correctness review.
**Acceptance criteria**: IV-reorder injection recovers cleanly post-fix; cost delta measured and documented; zero format change confirmed by opening pre-fix files.
**DoD**: PATCHES/0001 doc with evidence chain + validation results + review sign-off + rollback instructions.

──────────────────────────────────────────────────────────────
### G-002 — Hardware-accelerated AES for encrypted realms — CLOSED both legs: macOS rejected-with-evidence ../research/audits/G-002-hardware-aes-verdict.md; Linux/OpenSSL implemented PATCH 0017 ../research/audits/G-002-linux-crypto-reinit-closure.md
- **Domain**: G/I · **Type**: Performance optimization · **Priority**: P1 · **Status**: Completed 2025-12-11 — verdict: premise false on Apple platforms (hardware AES already via libcorecrypto/ccaes; key schedule NOT re-expanded per page; CCCryptorReset costs 0.1% CPU; all crypto combined ~3% — acceptance cap documented). Linux/OpenSSL reinit leg: CLOSED-IMPLEMENTED 2025-12-10 (PATCH 0017) — real per-page key-schedule re-expansion defect fixed and validated on linux/arm64.
- **Platforms**: ARM64 (iOS/Android/macOS), x86-64 (AES-NI) · **Parallelization**: independent; shares file with G-001 — land after G-001
- **Dependencies**: Q-001, Q-002; G-001 ordering of landing · **Complexity**: Medium-High · **Risk**: Medium · **Impact confidence**: Source-Verified (absence of intrinsics confirmed; magnitude Estimated)
**Problem** — CORRECTED PREMISE (2025-12-09, during G-001 implementation): crypto is delegated to platform libraries — CommonCrypto (Apple), BCrypt (Windows), OpenSSL EVP (Linux) — which are hardware-accelerated internally. The original "pure software" framing was wrong. THE REAL DEFECT confirmed in source: **per-page cipher reinitialization** — `EVP_CipherInit_ex` (Linux) / `CCCryptorReset` (Apple) is invoked for EVERY 4KB page crypt operation (encrypted_file_mapping.cpp crypt()). Full AES-256 key schedule expansion + EVP setup overhead per page instead of once per session. Additionally HMAC-SHA224 per page needs verification for the same reinit pattern (sha_crypto.cpp).
**Evidence**: grep audit 2025-12-09 — zero hits for aesenc/vaes/arm_neon/aesv8/intrinsics in crypto sources [Source-Verified]. Hardware AES typical speedup 5–25× per byte [Estimated, literature].
**Root cause**: implementation predates/ignores platform crypto acceleration; no use of system crypto libraries either.
**Source refs**: `util/aes_cryptor.hpp` (encryption primitives), `util/sha_crypto.cpp` (HMAC-SHA224), `encrypted_file_mapping.cpp` (call sites).
**Attention**: constant-time requirements; ARMv8 crypto extensions (AESE/AESMC/SHA256H), x86 AES-NI + SHA-NI; CommonCrypto/CryptoAPI platform alternatives; feature detection at runtime (cpuid/AT_HWCAP); side-channel parity.
**Objective**: hardware-accelerated AES (+SHA if applicable) on all supported architectures with runtime detection and software fallback, no behavioral change.
**Scope**: aes_cryptor/sha_crypto implementation layer only; call sites unchanged.
**Direction**: (1) measure current crypto cost share of encrypted commits (Q-002 encrypted workloads); (2) restructure crypt() to initialize the cipher once and reset only the IV per page — EVP_CipherInit_ex(ctx, NULL, NULL, key, iv) re-uses key schedule; CCCryptorReset already IV-only but verify cost; (3) audit HMAC sha path for same pattern. Expected win: eliminate per-page key-schedule overhead entirely.
**Alternatives**: (1) platform crypto libraries (dependency/certification trade-offs); (2) do nothing (rejected given production encryption).
**Expected impact**: encrypted commit/read CPU cost reduction potentially 3–10× on crypto-bound portions; measurable in Q-002 encrypted workloads · **Correctness constraints**: bit-exact output parity with software path (test vectors + differential fuzzing); HMAC integrity unchanged.
**Compatibility**: none — internal implementation detail.
**Implementation checklist**: [ ] measure baseline crypto throughput + share of encrypted commit CPU [ ] confirm intrinsics absence exhaustively [ ] implement ARM64 path [ ] implement x86-64 AES-NI path [ ] runtime detection + fallback [ ] differential test vectors [ ] benchmark delta.
**Validation**: correctness vectors pass on all arches; crash matrix unaffected; encrypted benchmarks improve or task rejected with data.
**Acceptance**: ≥3× crypto throughput on ARM64 device + x86-64 host, or documented evidence capping achievable win; zero correctness divergence.
**DoD**: measurements recorded in backlog; if rejected, verdict documented with numbers.

──────────────────────────────────────────────────────────────
### P-002 — Audit sync-failure error propagation in commit path — CLOSED-COMPLETE: ../research/audits/P-002-sync-failure-propagation.md
- **Domain**: P/B · **Type**: Investigation · **Priority**: P1 · **Status**: Completed 2025-12-09 — report: ../research/audits/P-002-sync-failure-propagation.md; verdict CONFIRMED defect class; spawned P-008 (fix); B-002 scope extended
- **Platforms**: all · **Parallelization**: independent · **Dependencies**: Q-001 · **Complexity**: Medium · **Risk**: Medium
**Problem**: behavior when msync/fsync/fcntl fails mid-commit (EIO, ENOSPC-adjacent, device errors) is unaudited: does the failure propagate, abort the commit safely, or leave partially-advanced state? Does the selector flip happen before/after failure detection? Async-commit failure path (`m_async_commit_has_failed`) audited only for sync sessions.
**Evidence**: research [R05] mapped happy path; failure paths explicitly out of scope; `run_writes` has failure handling but interaction with strict durability unverified.
**Source refs**: `group_writer.cpp` sync_according_to_durability; `db.cpp` low_level_commit error exits; `shared_realm.cpp` run_writes failure branches; `util/file.cpp` sync wrappers.
**Attention**: exception propagation across commit boundary; DB object state after failure; can a failed commit be retried; does failure corrupt the allocator's in-memory free-space state.
**Objective**: documented failure-semantics matrix (per failure point × platform) + fixes for any violation of atomic-publication invariant.
**Direction**: code audit + fault injection (Q-003 harness extended with injectable syscall failures, e.g. interposed fsync returning EIO).
**Expected impact**: correctness assurance · confidence: Hypothetical until audited.
**Acceptance**: matrix documented; any defect found spawned as new P0/P1 task; tests cover injection at each sync point.
**DoD**: audit report in research/ + tests + spawned tasks if any.

──────────────────────────────────────────────────────────────
### P-003 — Audit disk-full and partial-write behavior — CLOSED-COMPLETE: ../research/audits/P-003-disk-full-partial-write.md
- **Domain**: P · **Type**: Investigation · **Priority**: P1 · **Status**: Completed 2025-12-09 — report: ../research/audits/P-003-disk-full-partial-write.md; verdict: SIGBUS-crash defect class (unencrypted) confirmed structurally; F-001 upgraded to correctness-relevant; feeds P-008
- **Platforms**: mobile priority (iOS/Android low-storage reality) · **Parallelization**: independent · **Dependencies**: Q-001
**Problem**: ENOSPC during writeout or header write — partial write semantics unaudited; file-extension failure paths; does recovery handle a commit truncated by disk-full?
**Source refs**: `alloc_slab.cpp` extension paths; `group_writer.cpp` writeout; `db.cpp` commit.
**Attention**: fallocate preallocation interaction (F-001); iOS storage-full user reality; error surface to JS layer.
**Objective**: documented behavior + tests; defects spawned as tasks.
**Direction**: fault injection via small tmpfs/ulimit or interposed pwrite.
**Complexity**: Medium · **Risk**: Medium · **Confidence**: Hypothetical
**Acceptance**: behavior matrix documented; no silent corruption path found (or fixed).
**DoD**: report + tests + spawned tasks.

──────────────────────────────────────────────────────────────
### P-004 — Windows compaction crash-safety
- **Domain**: P/M · **Type**: Correctness fix (investigate-then-fix) · **Priority**: P2 · **Status**: Pending
- **Platforms**: Windows only · **Parallelization**: independent · **Dependencies**: Q-001, P-003 tangential
**Problem**: in-source WARNING: `compact()` "should NOT be exposed publicly on Windows because it's not crash safe" (db.cpp:1587) — yet realm-js exposes shouldCompactOnLaunch cross-platform without platform discrimination.
**Evidence**: source comment verbatim; realm-js `Realm.ts:441` exposes shouldCompactOnLaunch.
**Objective**: either make compaction crash-safe on Windows (transactional copy+rename protocol) or gate the API with documented platform behavior.
**Complexity**: Medium · **Risk**: Medium · **Confidence**: Source-Verified (the warning exists; exploitability unverified)
**Acceptance**: defect fixed or API gated + documented; crash-injection compaction-interrupt test green on Windows.
**DoD**: fix-or-gate decision recorded + test + docs.

──────────────────────────────────────────────────────────────
### P-005 — Directory-durability audit for file creation/renames — CLOSED-COMPLETE: ../research/audits/P-005-directory-durability.md — directory fsync shipped in PATCH 0009
- **Domain**: P/F · **Type**: Investigation · **Priority**: P2 · **Status**: Completed 2025-12-09 — report: ../research/audits/P-005-directory-durability.md; verdict CONFIRMED gap; spawned P-009
- **Platforms**: Linux/Android primary (directory fsync required); macOS/Windows audit too
**Problem**: realm creates files (realm, .lock, .management/, compaction outputs, note files) — unaudited whether directory entries are durable after creation/rename. Missing directory fsync → file loss after power loss even when contents were synced.
**Direction**: audit creation paths for fsync(dirfd) or platform equivalent; check compaction rename protocol especially.
**Complexity**: Low-Medium · **Risk**: Low · **Confidence**: Hypothetical
**Acceptance**: audit report; fixes spawned if gaps found.
**DoD**: report + any spawned tasks.

──────────────────────────────────────────────────────────────
### P-006 — Storage-path FIXME/TODO defect sweep — CLOSED-COMPLETE: ../research/audits/P-006-fixme-sweep.md — triage spawned/verified against existing tasks
- **Domain**: P · **Type**: Investigation · **Priority**: P2 · **Status**: Completed 2025-12-09 — report: ../research/audits/P-006-fixme-sweep.md; spawned P-007
**Problem**: realm-core storage files contain FIXME comments acknowledging correctness-relevant gaps (e.g. G-001's FIXME was one). Systematic triage needed.
**Direction**: enumerate FIXMEs in db.cpp, group_writer.cpp, alloc_slab.cpp, encrypted_file_mapping.cpp, file_mapper.cpp, realm_coordinator.cpp; classify (correctness/perf/cosmetic); spawn tasks for correctness class.
**Complexity**: Low · **Risk**: Low · **Confidence**: n/a
**Acceptance**: triage report; zero unclassified correctness FIXMEs.
**DoD**: report + spawned tasks cross-linked.

──────────────────────────────────────────────────────────────
### P-007 — Multi-process first-open initialization race — CLOSED-VERDICT: ../research/audits/P-007-first-open-reset-race.md
- **Domain**: P/K · **Type**: Investigation (correctness) · **Priority**: P1 · **Status**: Investigation complete 2025-12-09 — verdict: exploitability confirmed-by-analysis (orphaned-inode silent divergence); fix = multi-process reset protocol design (Medium-Large), interim mitigation documented. Report: ../research/audits/P-007-first-open-reset-race.md
- **Platforms**: all; iOS app-groups/extensions scenario primary · **Parallelization**: independent · **Dependencies**: Q-001
- **Complexity**: Medium · **Risk**: Medium · **Impact confidence**: Source-Verified FIXME; exploitability Hypothetical
**Problem**: FIXME at shared_realm.cpp:279: Realm file initialization during first-open is not multi-process-safe — concurrent first-open by two processes (iOS app + extension sharing app-group container is a real production topology) may interleave file initialization → corruption or failed initialization. Spawned from P-006 sweep.
**Evidence**: source FIXME verbatim [Source-Verified]; user-facing scenario realism high on iOS.
**Source refs**: `object-store/shared_realm.cpp:279` and initialization path it guards; `db.cpp` file creation/opening handshake (SharedInfo initialization).
**Attention**: file-creation atomicity (O_EXCL semantics); SharedInfo initialization handshake; interprocess lock file ordering; partial-initialization detection and recovery.
**Objective**: severity assessment first (can corruption actually occur or is it defended downstream?), then fix design (creation serialization protocol) if confirmed.
**Direction**: audit creation/open handshake in db.cpp + shared_realm; construct two-process first-open race test; classify outcome (benign failure vs corruption); implement serialization if corruption reachable.
**Correctness constraints**: first-open latency must not regress materially; single-process path unchanged.
**Implementation checklist**: [ ] audit handshake [ ] race reproduction test [ ] severity classification [ ] fix or document-benign verdict.
**Validation**: race test deterministic-fails pre-fix / passes post-fix; no regression in normal open paths.
**Acceptance**: verdict documented; corruption class eliminated if confirmed.
**DoD**: report + fix/tests or documented-benign verdict with proof.

──────────────────────────────────────────────────────────────
### P-008 — FIX: recover-or-clean-close semantics for sync commit failure — COMPLETE: commit-failure recovery PATCH 0003, injection-validated
- **Domain**: P/B · **Type**: Correctness fix · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: all (ENOSPC mobile-critical) · **Parallelization**: conflicts with C-tasks in group_writer.cpp — implement BEFORE C-002/003 lands or coordinate; transaction.cpp/object-store disjoint
- **Dependencies**: Q-001, Q-003 (validation) · **Complexity**: Medium-High · **Risk**: High (failure-recovery correctness) · **Impact confidence**: Source-Verified defect (P-002-A)
**Problem**: sync commit failure inside do_commit leaks the write mutex, leaves transaction in Writing stage, no free-space reset — Realm instance permanently poisoned; no recovery path exists (P-002-A). Additionally commit failure semantics ambiguous (P-002-B) and ENOSPC tail-garbage accumulates (P-002-C).
**Evidence**: audit report ../research/audits/P-002-sync-failure-propagation.md — full execution-path trace verified on pinned revision.
**Root cause**: `commit_and_continue_as_read`/`Transaction::commit` never wrap do_commit in recovery logic; object-store never catches.
**Source refs**: `transaction.cpp:263-342` (try starts after do_commit), `db.cpp:2521` low_level_commit, `group_writer.cpp:1374` GroupCommitter::commit, `object-store/shared_realm.cpp:1059`, `impl/realm_coordinator.cpp:766`.
**Attention**: end_write_on_correct_thread ownership/thread constraints; reset_free_space_tracking reconstructs from committed versions — safe; interprocess mutex release ordering; async-state machine interaction (m_async_stage); remap_and_update_refs partial state.
**Objective**: after any commit failure: (1) write mutex correctly released, (2) transaction/Realm either cleanly closable OR fully reusable for subsequent writes — one of the two contracts chosen explicitly and enforced+tested, (3) semantics documented (incl. ambiguity of durability post-failure), (4) ENOSPC tail-truncation evaluated, implemented if safe.
**Direction**: wrap do_commit in try/catch in both commit_and_continue_as_read and Transaction::commit; recovery sequence: reset_free_space_tracking → end_write_on_correct_thread (correct thread!) → stage cleanup → rethrow with enriched error. Prefer "reusable-instance" contract if validation proves it correct under fault injection; otherwise "clean-close-only" contract documented.
**Alternatives**: process-level documentation-only (rejected — mobile disk-full is real); retry-in-place inside commit (rejected — masks device errors, unbounded).
**Correctness constraints**: recovery must not itself throw (noexcept discipline); ordering-point invariants unaffected (failure paths only); must not mask the original exception.
**Implementation checklist**: [ ] design recovery sequence + thread-ownership audit [ ] implement core recovery wrap [ ] object-store propagation semantics [ ] tail-truncation evaluation (cross-platform safety) [ ] fault-injection tests: failure at each matrix point → verify clean close AND/OR successful subsequent commit [ ] ENOSPC integration test (small tmpfs) [ ] documentation of post-failure contract for binding/API docs.
**Validation checklist**: Q-003 extended matrix (syscall-failure injection); post-failure reuse test deterministic; TSAN clean; zero regression normal path.
**Acceptance**: after injected failure at ANY matrix point: instance closes cleanly without deadlock; if reuse-contract chosen: subsequent commit succeeds and file validates; error surfaces to JS accurately.
**DoD**: PATCHES doc + tests + documented contract + review.

──────────────────────────────────────────────────────────────
### P-009 — Directory fsync after file creation/rename — COMPLETE: directory fsync PATCH 0009, compaction validated
- **Domain**: P/F · **Type**: Correctness fix · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: POSIX primary (Linux/Android); evaluate Apple/Windows equivalents · **Dependencies**: Q-001 · **Complexity**: Low · **Risk**: Low · **Confidence**: Source-Verified gap (P-005 audit)
**Problem**: no directory synchronization anywhere in core; compaction rename and initial file creation not durable across power loss on POSIX.
**Direction**: fsync(dirfd) after rename in compact() and after initial file set creation; validate no measurable cost (operations are rare).
**Acceptance**: fault-injection: power-loss-simulated post-compaction preserves rename; zero regression.
**DoD**: patch + tests + PATCHES doc.

═══════════════════════════════════════════════════════════════
DOMAIN B — TRANSACTIONS & COMMIT PROTOCOLS
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### B-001 — Expose async grouped commits as `writeAsync` in realm-js — SHIPPED-COMPLETE: writeAsync strict-durability validated 11/11 + SIGKILL trials; release batching ~90-105us/commit
- **Domain**: B/J · **Type**: API improvement + performance · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: all · **Parallelization**: parallel with C-tasks (disjoint code: binding/object-store vs db/sync layer)
- **Dependencies**: B-002 (audit) · Q-002 (baseline) · **Complexity**: Medium · **Risk**: Medium · **Impact confidence**: Measured (grouped amortization 4–13µs/commit vs 256µs measured [R07]; end-to-end magnitude Estimated)
**Problem**: every `realm.write()` pays full persistence cost on the calling thread (JS thread in RN/Node). Object-store's async grouped-commit machinery (batch ≤20 commits per sync round, helper-thread disk sync, completion callbacks strictly post-durability) is production-proven in other SDKs but unreachable from JS — JSI spec binds only synchronous begin/commit/cancel.
**Evidence**: `shared_realm.cpp` async_begin_transaction:915 / async_commit_transaction:939 / run_writes with run_limit=20; verified callback-fires-after-`complete_async_commit` chain [R01/R05 — strict-durability compatible]; js_spec.yml Realm section exposes sync-only methods.
**Root cause**: binding layer never extended to async surface.
**Source refs**: core `shared_realm.cpp`; bindgen `js_opt_in_spec.yml` (~L365-373 Realm methods), templates `jsi.ts`/`node.ts`; `packages/realm/src/Realm.ts` write():1061, commitTransaction():1102.
**Attention**: completion-callback threading (which scheduler/executor delivers); AsyncHandle lifetime; exception propagation through std::exception_ptr; interleaving with sync writes on same instance; sync-session pause interplay in run_writes; visibility-before-durability semantic for other readers (documented, acceptable — unacknowledged writes carry no durability promise).
**Objective**: `realm.writeAsync(fn): Promise<T>` resolving strictly post-durability, plus manual begin/commitAsync pairing; zero change to sync write path; strict durability preserved end-to-end.
**Scope**: bindgen spec + templates + Realm.ts API + scheduler integration (RN + Node) + docs/tests. No core changes anticipated.
**Direction**: bind existing object-store methods; marshal completion through scheduler to JS thread; promise resolve=ack. Test interleavings per B-002 findings.
**Alternatives**: (1) JS-level write queue over sync commits (rejected: still serializes full durability cost); (2) worker-thread Realm (orthogonal, larger); (3) no new API, just docs (rejected: impossible — machinery unbound).
**Expected impact**: small-commit throughput ≈10–20×; JS-thread commit blocking eliminated (event-loop lag → ~0 for commit-bound apps); energy reduction from fewer sync rounds · **Correctness constraints**: promise resolution MUST NOT precede durability; error paths must reject with real failure; cancellation semantics exact.
**Compatibility**: additive API only; sync write() behavior byte-identical.
**Implementation checklist**: [ ] B-002 findings reviewed [ ] spec entries for async methods [ ] bindgen regeneration [ ] TS API + types [ ] RN scheduler delivery verified in example app [ ] Node scheduler verified [ ] close-during-flight tests [ ] error/cancel tests [ ] interleave-sync-write tests [ ] docs incl. batching semantics (20/round) and visibility caveat [ ] benchmark comparison vs baseline.
**Validation**: durability kill-test (kill after resolve → data present; before resolve → no corruption); throughput ≥10× on small-commit stream or documented cap; event-loop lag improvement measured; zero regressions in existing suite.
**Acceptance**: all validation green on macOS+Linux+Android; RN example demonstrates correct usage.
**DoD**: merged + docs + examples + benchmark records + review.

──────────────────────────────────────────────────────────────
### B-002 — Audit async-commit machinery edge cases (pre-binding verification) — CLOSED-COMPLETE: ../research/audits/B-002-async-machinery-edge-cases.md — edge cases audited; wedge defect spawned+fixed as P-010/PATCH 0012
- **Domain**: B/P · **Type**: Investigation · **Priority**: P1 · **Status**: Completed 2025-12-09 — report: ../research/audits/B-002-async-machinery-edge-cases.md; verdict: NO BLOCKER for B-001; 7 design constraints + 8 validation tests specified; key findings: commit-cancel is callback-only, close() forces sync durability, sync-failure loses commits + intentional read-lock leak
- **Dependencies**: Q-001 · **Parallelization**: independent, gates B-001 implementation start
**Problem**: before exposing async machinery to JS, edge cases must be verified on pinned revision: close during pending sync (state machine Idle/Requesting/HasLock/HasCommits/Syncing), sync failure delivery, multi-instance same file, interleaving sync writes with queued async, notifier-only transactions, sync-session interaction.
**Evidence**: machinery designed for SDK-internal use; JS exposure widens misuse surface (arbitrary interleavings).
**Source refs**: `shared_realm.cpp` run_writes/prepare_for_close/complete_async_commit; `impl/realm_coordinator.cpp` write-mutex handoff.
**Objective**: documented edge-case matrix + tests for each; any defect spawned as correctness task before B-001 ships.
**Direction**: unit-level C++ or JS-driven tests through prototype binding; state-machine coverage per close timing.
**Complexity**: Medium · **Risk**: Medium · **Confidence**: Source-Verified machinery exists; edge behavior Hypothetical
**Acceptance**: matrix complete; defects triaged; B-001 design constraints updated.
**DoD**: report + tests + updated B-001 notes.

──────────────────────────────────────────────────────────────
### B-003 — Durability watermark exposure (latest-durable-version query) — ANALYZED-DEFERRED 2025-12-09: ../research/audits/B-003-watermark-analysis.md — complexity re-rated (no watermark state exists; multi-path plumbing); post-crash use already served by reopen semantics; respawn with concrete consumer
- **Domain**: B/O · **Type**: API improvement · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: B-001 (watermark meaningful with async commits) · **Platforms**: all
**Problem**: applications cannot query which version is durable — needed for post-crash reconciliation diagnostics and checkpoint logic in strict-durability apps.
**Direction**: expose existing version-tracking state (SharedInfo/version manager) read-only via binding; trivial correctness in sync mode, real value in async mode.
**Alternatives**: inferring from promise resolution only (loses cross-process/diagnostic utility).
**Complexity**: Low · **Risk**: Low · **Confidence**: Estimated
**Acceptance**: monotonicity tests; correctness under batching; docs.
**DoD**: API + tests + docs.

──────────────────────────────────────────────────────────────
### B-004 — Adaptive batching investigation — CLOSED 2025-12-09: verdict ../research/audits/B-004-adaptive-batching.md — implicit demand-driven batching already adaptive; no new machinery justified; depth emerges from burstiness (measured 90us at depth-100 vs 290us unbatched) for grouped commits
- **Domain**: B/K · **Type**: Investigation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: B-001 shipped + production-shaped measurements (Q-005)
**Problem**: run_limit=20 is a fixed constant; batching window latency-vs-throughput trade-off uncharacterized: under low load, does a write wait unnecessarily? under burst, is 20 optimal? No adaptive sizing exists.
**Direction**: measure latency distribution of writeAsync under varying load; evaluate deadline-based or size-based adaptive flush; only implement if measurements show meaningful tail-latency cost.
**Complexity**: Medium · **Risk**: Low · **Confidence**: Hypothetical
**Acceptance**: characterization report; implement-or-reject verdict with data.
**DoD**: report + either follow-up task or rejection rationale.

──────────────────────────────────────────────────────────────
### B-005 — Write-coalescing ergonomics for batch write patterns — CLOSED-SATISFIED 2025-12-09: ../research/audits/B-005-coalescing-ergonomics.md — writeAsync IS the ergonomic answer; migration guidance recorded
- **Domain**: B/J · **Type**: API improvement · **Priority**: P3 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: B-001
**Problem**: apps doing N sequential `write()` calls pay N× durability round-trips even though semantics often permit one transaction or grouped batching; ergonomic helper could capture most of writeAsync's benefit without app restructuring.
**Direction**: evaluate `batchWrites` helper or documented queue-drain pattern; prefer documentation-first; implement only if pattern proves awkward in real migration cases.
**Complexity**: Low · **Risk**: Low · **Confidence**: Hypothetical
**Acceptance**: decision recorded with migration-case evidence.
**DoD**: guide published or helper merged.

═══════════════════════════════════════════════════════════════
DOMAIN C+F — FILESYSTEM SYNCHRONIZATION & PLATFORM STORAGE
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### C-001 — Sync-protocol v2 scaffolding with runtime fallback flag — COMPLETE: REALM_SYNC_PROTOCOL infrastructure shipped
- **Domain**: C · **Type**: Architectural improvement (small) · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-001 · **Parallelization**: prerequisite for C-002/003/004 — implement first, quick
**Problem**: protocol changes need safe rollout: runtime-switchable v1 (legacy exact) / v2 (minimal) so regressions can be A-B compared and field-rolled-back without recompile.
**Direction**: env/compile flag `REALM_SYNC_PROTOCOL` read at DB init; branch points centralized at sync_according_to_durability + GroupCommitter header sync, not scattered.
**Complexity**: Low · **Risk**: Low · **Confidence**: n/a
**Acceptance**: v1 path byte-identical syscall sequence to pre-change (verified by tracing); v2 stubs ready.
**DoD**: scaffolding merged + v1-equivalence trace evidence.

──────────────────────────────────────────────────────────────
### C-002 — Apple minimal sync protocol (eliminate coverage-redundant msync) — VALIDATED: minimal2 crash-safe 12/12, release 2.48x tiny-commit speedup
- **Domain**: C/F · **Type**: Performance optimization · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: macOS, iOS (APFS) · **Dependencies**: C-001, Q-002, Q-003, O-001 · **Parallelization**: parallel with C-003/C-004 (disjoint platform branches)
- **Complexity**: Medium · **Risk**: High (sync protocol — but contract-preserving) · **Impact confidence**: Measured (macOS host)
**Problem**: per commit: N×msync(MS_SYNC) per mmap window + 2×F_BARRIERFSYNC. Measured proof: after F_BARRIERFSYNC alone, residual fsync = 0µs — barrier self-writeouts all mmap dirt; msync rounds are coverage-redundant on Darwin. Small commit costs 256µs vs 57µs minimal-correct reference.
**Evidence**: [R07] verify_barrier_coverage experiment; XNU vfs/msync analysis [R03]; protocol equivalence argument [R05] — ordering points X/Y untouched, only redundancy removed.
**Root cause**: defensive layering written for generic POSIX assumptions, never revalidated against actual Darwin semantics.
**Source refs**: `group_writer.cpp` sync_according_to_durability:308 + num_map_windows:87 (hpp); `util/file.cpp` File::sync:1073/barrier:1089; GroupCommitter::commit:1374.
**Attention**: flush() ≠ sync() separation — encrypted writeout flush is essential and stays; F_BARRIERFSYNC on non-apfs volumes promotes to F_FULLFSYNC (external drives — document); MS_ASYNC pipelining kick optional sub-experiment.
**Objective**: v2-apple: skip per-window msync when v2; barriers remain exactly as-is. Target ≈4× small-commit latency improvement, validated per acceptance.
**Scope**: group_writer/file_mapper sync paths, Apple branch only, behind C-001 flag.
**Direction**: implement minimal first; optional MS_ASYNC-kick experiment behind sub-flag, keep-or-drop by measurement.
**Alternatives**: F_FULLFSYNC everywhere (rejected: 4ms — and changes durability tier beyond strict requirement analysis); single full msync of whole file (still redundant).
**Expected impact**: small-commit 256→~57µs class; encrypted commits more (dedup compounding) · **Correctness constraints**: ordering points X/Y invariant; flush paths intact; barrier count unchanged.
**Compatibility**: none — runtime behavior only, format untouched.
**Implementation checklist**: [ ] v2 branch skips window msyncs [ ] header msync removed, flush retained [ ] MS_ASYNC kick experiment measured, keep/drop decision [ ] trace-verified syscall reduction [ ] crash matrix green v2-on [ ] benchmarks: small/large/burst × encrypted/unencrypted [ ] iOS physical-device validation run [ ] external-volume behavior documented.
**Validation**: Q-003 matrix; Q-004 regression gates; device matrix (1+ recent iOS device); low-memory-pressure scenario.
**Acceptance**: ≥3× small-commit latency improvement; zero crash-matrix failures; no large-transaction regression >5%.
**DoD**: PATCHES doc + evidence + review + rollback verified (flag off = v1 trace-identical).

──────────────────────────────────────────────────────────────
### C-003 — Linux/Android minimal sync protocol (writeback pipelining + msync elimination) — CLOSED-VALIDATED (Linux leg): ../research/audits/C-003-linux-protocol-validation.md
- **Status**: Completed 2025-12-10 — minimal2 validated on real Linux kernel: 2.5-6× tiny-commit speedup, crash matrix 20/20 both protocols, upstream suites 1659/1659 both modes, writeAsync 11/11, multiproc hammer PASS. Android device leg remains device-blocked; bare-metal re-validation noted as follow-up. Evidence: ../research/audits/C-003-linux-protocol-validation.md
- **Domain**: C/F · **Type**: Performance optimization · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: Linux, Android (ext4 primary, f2fs noted) · **Dependencies**: C-001, Q-002, Q-003, O-001 · **Parallelization**: parallel with C-002
- **Complexity**: Medium-High · **Risk**: High · **Impact confidence**: Source-Verified mechanism + Estimated magnitude (no Linux device measurements yet)
**Problem**: Linux msync(MS_SYNC) is NOT a no-op — mm/msync.c (v6.12) calls vfs_fsync_range(datasync=1): each window msync = full fdatasync-equivalent (write+wait+journal+device flush), sequential per window. Realm pays ~N+2 flush rounds per commit. Also msync triggers journal transactions per call on ext4.
**Evidence**: kernel source analysis [R02]; mechanism certain, magnitude unmeasured on target devices.
**Source refs**: same core files as C-002; Linux kernel mm/msync.c, fs/sync.c reference.
**Attention**: sync_file_range(SYNC_FILE_RANGE_WRITE) is WB_SYNC_NONE — pure writeback kick, no wait, no journal — correct pipelining primitive; fdatasync vs fsync metadata semantics (C-005); encrypted interaction (pwrites don't need msync at all — dedup interacts with C-006).
**Objective**: v2-linux: replace per-window msync with pipelined sync_file_range kicks + single file-wide sync per ordering point (barrier() already is fsync on Linux).
**Direction**: implement, measure syscall counts (bpftrace) + latency on ext4; validate ordering semantics unchanged (writeback completion still guaranteed by final fdatasync/fsync).
**Alternatives**: (1) msync(MS_ASYNC) kicks (deprecated semantics, no-op on Linux — useless); (2) per-window fdatasync range (still N rounds); (3) O_DIRECT rewrite (rejected — architectural).
**Correctness constraints**: write-before-barrier ordering preserved — kernel guarantees dirty pages written before fdatasync completes; ordering points X/Y invariant.
**Implementation checklist**: [ ] v2 branch implementation [ ] bpftrace flush-count evidence (expect N+2 → ~2) [ ] ext4 benchmark [ ] f2fs validation if obtainable (documented gap otherwise) [ ] crash matrix green [ ] Android physical device run [ ] encrypted+unencrypted matrix.
**Acceptance**: flush rounds per commit reduced to O(1) verified by tracing; no crash failures; latency improvement measured (target ≥2× small-commit, revise per device reality).
**DoD**: PATCHES doc + evidence chain + rollback verification.

──────────────────────────────────────────────────────────────
### C-004 — Windows flush-range coalescing
- **Domain**: C/F · **Type**: Performance optimization · **Priority**: P2 · **Status**: Pending
- **Platforms**: Windows (NTFS) · **Dependencies**: C-001, Q-002, Q-003 · **Parallelization**: parallel with C-002/003
**Problem**: FlushViewOfFile issued per mapping window; adjacent dirty ranges not merged; FlushFileBuffers possibly multiplied per window (needs audit of file_mapper.cpp Windows branch first).
**Evidence**: code structure mirrors POSIX path; Windows semantics documented-only [R04 — closed-source, DOC/INF confidence].
**Direction**: audit first, then implement dirty-range coalescing + single FlushFileBuffers per ordering point; ETW-verified IRP reduction.
**Complexity**: Medium · **Risk**: Medium-High · **Confidence**: Estimated
**Acceptance**: ETW flush-count reduction; crash matrix (process-kill) green; latency improvement on NTFS.
**DoD**: PATCHES doc + evidence.

──────────────────────────────────────────────────────────────
### C-005 — fdatasync-for-barrier evaluation on POSIX — CLOSED-EVALUATED-REJECTED: no measurable benefit in real commit patterns (1.62 vs 1.54ms, noise); see C-003 validation audit
- **Domain**: C/F · **Type**: Performance optimization · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: Linux/Android (macOS lacks fdatasync benefit — barrier model differs) · **Dependencies**: C-003
**Problem**: fsync syncs metadata (mtime etc.) irrelevant to realm's consistency design; fdatasync avoids some journal work on ext4. Magnitude filesystem-dependent.
**Direction**: measure after C-003 lands; implement only if measurable win; POSIX semantics documented (mtime persistence irrelevant to correctness here).
**Complexity**: Low · **Risk**: Low-Medium · **Confidence**: Hypothetical magnitude
**Acceptance**: measured decision either way.
**DoD**: decision record; implement if justified.

──────────────────────────────────────────────────────────────
### C-006 — Encrypted fsync deduplication (one fsync per file per commit round) — CLOSED-COMPLETE: PATCH 0010 coalescing + PATCH 0013 IV-cache narrowing (iv_reads 35→1); floor fully decomposed
- **Domain**: C/G · **Type**: Performance optimization · **Priority**: P1 · **Status**: Completed 2025-12-11 — floor decomposition + PATCH 0013 validation: ../research/audits/G-002-encrypted-commit-floor-closure.md (naming note: PATCH 0013 belongs to this lineage, not canonical G-002)
- **Platforms**: all · **Dependencies**: G-001 (land ordering fix first — same code), C-001, Q-002/Q-003 · **Parallelization**: parallel with C-002/003 implementation-wise, but sequence after G-001
- **Complexity**: Medium · **Risk**: High (touches flush ordering) · **Impact confidence**: Source-Verified mechanism
**Problem**: WriteWindowMgr::sync_all_mappings → per-window MapWindow::sync → EncryptedFileMapping::sync → fsync(fd) — the SAME fd fsynced once per window per commit round.
**Evidence**: call chain mapped in research [R01]; mechanism certain.
**Direction**: two-phase restructure: phase 1 flush all windows (writes+IV/ciphertext ordering per G-001); phase 2 single fsync per unique fd; then barrier. Dedup keyed on EncryptedFile identity.
**Correctness constraints**: all ciphertext+IV writes complete before barrier 1 — preserved trivially (flush phase unchanged in content, reordered in structure).
**Acceptance**: syscall-count reduction ≥50% at 3+ windows (trace-verified); crash matrix green; encrypted latency improvement measured.
**DoD**: PATCHES doc + evidence + review.

──────────────────────────────────────────────────────────────
### F-001 — File preallocation growth-policy evaluation — CLOSED-MEASURED-VERDICT (ext4): growing commits +20-25% median; geometric growth already amortizes; implementation unjustified: ../research/audits/F-001-preallocation-verdict.md
- **Domain**: F/D · **Type**: Performance optimization (investigate-first) · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: Linux/Android ext4+F2FS primary; evaluate APFS/NTFS after · **Dependencies**: Q-002, C-003 · **Parallelization**: independent
**Problem**: (1) CORRECTNESS-UPGRADED per P-003 audit: slab growth allocates logical refs but physical blocks stay lazily-allocated sparse — unencrypted mmap writeout faults can SIGBUS-crash on ENOSPC; physical preallocation converts this to catchable exceptions. (2) Performance: logical growth already geometric (grow_slab 128K-doubling-64MB, alloc_slab.cpp:446) — so journal-cost-per-extension is partially amortized already; remaining question is per-commit physical extension cost + fragmentation. File::prealloc already has full platform implementations — reuse, do not reinvent.
**Direction**: first measure extension-heavy commit stream tracing journal commits; implement geometric-chunk fallocate in SlabAlloc extension path only if measurement justifies; validate interaction with file-size semantics everywhere size is consumed (compaction, backup, user-visible size).
**Correctness constraints**: preallocated-tail must not be interpreted as valid data; header file-size semantics exact; crash matrix green.
**Alternatives**: larger fixed slab growth; fallocate KEEP_SIZE variants.
**Complexity**: Medium · **Risk**: Medium · **Confidence**: Hypothetical
**Acceptance**: measured verdict; if implemented: latency improvement on extension-heavy streams, zero size-semantic regressions.
**DoD**: decision record + evidence.

──────────────────────────────────────────────────────────────
### F-002 — Cross-filesystem measurement matrix — LINUX-LEGS-CLOSED: minimal2 wins on all filesystems (ext4 1.6×, btrfs 1.8×, overlay 2.5×): ../research/audits/F-002-cross-filesystem-linux.md — mobile/NTFS legs remain device-blocked
- **Domain**: F/Q · **Type**: Benchmarking · **Priority**: P3 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: ext4, F2FS, XFS, Btrfs, APFS, NTFS · **Dependencies**: Q-002, C-002/003/004
**Problem**: all protocol reasoning validated on subset (macOS host + kernel source); real device behavior variance (eMMC vs UFS vs NVMe, flash translation layers, volatile write caches) unmeasured. Research [R07] defined methodology but runs not executed.
**Direction**: run Q-002 suite + flush-count tracing per filesystem/device class; publish matrix; feed deviations back into C-tasks as needed.
**Complexity**: Medium (device logistics) · **Risk**: Low · **Confidence**: n/a
**Acceptance**: matrix published; deviations triaged into backlog.
**DoD**: matrix + follow-up tasks if any.

═══════════════════════════════════════════════════════════════
DOMAIN D — STORAGE ENGINE
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### D-001 — Write-amplification quantification under shadow paging — CLOSED: ../research/audits/D-001-write-amplification.md — WAF ~2 orders magnitude per tiny commit
- **Domain**: D · **Type**: Investigation (instrumentation-heavy) · **Priority**: P1 · **Status**: Completed 2025-12-09 — report ../research/audits/D-001-write-amplification.md; verdict: storage-traffic amplification ~2 orders of magnitude per tiny commit (full-page writeout cascade), freelist reuse healthy in steady-state, CR-6 657MB anomaly fed to D-002, E-002 promotion recommended
- **Dependencies**: Q-002, O-001 · **Platforms**: all · **Parallelization**: independent
**Problem**: shadow paging copies entire pages per modified object; copy-on-write cascades up the B-tree; free-space blocks are rewritten per commit. Total bytes-written per logical byte modified is unquantified — yet it drives commit time, flash wear, and journal traffic. No optimization in D/E/C domains can be prioritized correctly without this number.
**Evidence**: writeout path writes full pages regardless of dirt size [R01 — mechanism Source-Verified]; magnitude unknown.
**Source refs**: `group_writer.cpp` writeout recursion; `alloc_slab.cpp` copy-on-write allocation; free-space persistence writes.
**Attention**: per-commit dirty-page census; write amplification factor (WAF) per workload class; interaction with 16KB vs 4KB page size on Apple.
**Objective**: measured WAF per Q-002 workload + breakdown (data pages / interior tree nodes / free-space bookkeeping / header); published report feeding prioritization of D-005/E-002/F-001.
**Direction**: instrument writeout counting (build on O-001 hooks); compare workloads 1-object-commit vs large transactions.
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a (measurement task)
**Acceptance**: report with per-workload WAF + breakdown; at least one workload mirroring production shape (Q-005).
**DoD**: report in research/ + prioritization recommendations recorded in this backlog.

──────────────────────────────────────────────────────────────
### D-002 — Free-space fragmentation and reclamation — CLOSED 2025-12-09: verdict ../research/audits/D-002-fragmentation.md — zero steady-state growth in uniform (30k ops) and varied-size (12k+ ops) churn; hysteresis is high-water-mark by design; compaction mitigation exists (P-009 hardened); cross-version pinning belongs to D-003; allocator work REJECTED with evidence
- **Domain**: D · **Type**: Investigation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002 · **Platforms**: all
**Problem**: free-space management (freelists in alloc_slab) behavior under long-running churn workloads unknown: fragmentation growth, file-size hysteresis (grows never shrinks), freelist search cost scaling. Mobile apps run for months.
**Source refs**: `alloc_slab.hpp` freelist machinery (L479-565); `db.cpp` free_space accounting.
**Direction**: churn benchmark (create/delete cycles over hours-scale compressed time); measure file size vs live data ratio, freelist length distribution, alloc latency drift; verdict on need for online defrag/allocator improvements.
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: fragmentation curve + reclamation efficiency numbers; implement-or-defer verdict for allocator work.
**DoD**: report + verdict.

──────────────────────────────────────────────────────────────
### D-003 — Version pinning and storage retention — CLOSED 2025-12-09: verdict ../research/audits/D-003-version-pinning.md — NO frozen-object machinery exists in this branch (scope reduction); single-version pinning measured bounded-cost (identical trajectories pinned vs control); sliding-pin is app-level threading concern; no core work justified
- **Domain**: D/K · **Type**: Investigation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002 · **Platforms**: all (mobile-critical)
**Problem**: live reads, frozen objects, and notification state pin old versions — preventing free-space reclamation → file growth unbounded under listener-heavy usage. Pinning behavior of realm-js object lifecycle (JS GC timing vs native version release) particularly uncharacterized: a frozen object held in JS pins native versions regardless of native refcounting.
**Source refs**: db.hpp version management; object-store frozen-object machinery; binding object lifetime.
**Direction**: measure file growth under pinned-listener workloads; characterize JS-GC-induced pinning latency; document app-level mitigations; evaluate aggressive reclamation options only if problem confirmed severe.
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: pinning-lifetime distribution measured; growth curve documented; mitigation guidance or follow-up tasks.
**DoD**: report + verdict.

──────────────────────────────────────────────────────────────
### D-004 — Compaction automation heuristics — CLOSED 2025-12-09: verdict ../research/audits/D-004-compaction-heuristics.md — automation REJECTED: no fragmentation defect (D-002), high-water-mark re-growth makes scheduled compaction pure cost; shouldCompactOnLaunch after transient peaks is correct existing pattern; app guidance documented
- **Domain**: D/M · **Type**: Performance/feature improvement · **Priority**: P3 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: D-002, D-003 (evidence of need), P-004 (Windows safety first)
**Problem**: compaction exists (compact() + shouldCompactOnLaunch exposed in Realm.ts:441) but manual/opportunistic-only; no fragmentation-triggered guidance; compaction cost itself uncharacterized (time × file size, blocking behavior).
**Direction**: after D-002/D-003 evidence: implement smarter default heuristics or documented guidance; measure compaction cost curve; do NOT auto-compact without explicit opt-in design.
**Complexity**: Medium · **Risk**: Medium · **Confidence**: Hypothetical
**Acceptance**: evidence-based decision; improved heuristics or documented guidance.
**DoD**: decision + implementation or rejection.

──────────────────────────────────────────────────────────────
### D-005 — Append-only commit-record feasibility study (WAL-inspired single-sync strict commit) — CLOSED-NO-GO 2025-12-09: ../research/audits/D-005-wal-feasibility.md — feasibility report complete; rejected with evidence (writeAsync captured practical value; format-change cost unjustifiable); respawn conditions explicit
- **Domain**: D/B · **Type**: Research · **Priority**: P3 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: completion of C-002/003/006 + D-001 + production-shaped measurements showing residual commit-protocol cost dominates · **Parallelization**: long-running background research
**Problem**: even with minimal sync protocol, shadow paging requires ≥2 ordering barriers per strict commit; SQLite WAL achieves strict durability with 1 fsync/commit via append-only checksummed commit records (24µs reference measured [R07]). Whether realm could adopt commit-record journaling for small transactions (format change) is a high-cost/high-reward open question.
**Evidence**: measured 10× gap (57µs vs 24µs minimal references) [R07]; but post-C-002 real gap unknown — must re-measure first.
**Attention**: dual-format compatibility; checkpoint migration back into shadow-paged main file; interaction with mmap readers (WAL index equivalent); encryption+HMAC composition; multi-process coordination.
**Objective**: feasibility report with prototype-quality design + honest cost-benefit; explicit go/no-go. This is the ONLY sanctioned format-change research.
**Direction**: design doc first, throwaway prototype second, no production implementation in this task.
**Complexity**: Architectural · **Risk**: High · **Confidence**: Hypothetical
**Acceptance**: report + explicit verdict; if go, spawned implementation epic with own validation plan.
**DoD**: report + verdict recorded.

═══════════════════════════════════════════════════════════════
DOMAIN E — MEMORY-MAPPED I/O & VIRTUAL MEMORY
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### E-001 — Mapping-window geometry characterization — PARTIAL (Linux fault evidence in E-003 audit): low fault pressure, no geometry change justified; device working-set leg platform-blocked
- **Domain**: E · **Type**: Investigation · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002, O-001 · **Platforms**: all; mobile-critical (1MB windows) · **Parallelization**: independent
**Problem**: window geometry (num_map_windows=16; mobile window ~1MB) is hard-coded folklore: never validated against page-fault rates, working-set sizes, or writeout batching efficiency. Window count affects both fault frequency and per-commit sync round count (C-domain compounding).
**Source refs**: `group_writer.hpp` num_map_windows:87; `util/encrypted_file_mapping.cpp` window management; file_mapper.cpp mapping reuse.
**Direction**: measure fault rates + window churn across workloads and file sizes; model geometry sensitivity (larger windows / more windows / adaptive); verdict on tunables.
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: fault-rate curves per geometry variant on ≥2 platforms; verdict with data.
**DoD**: report + tuning recommendation or rejection.

──────────────────────────────────────────────────────────────
### E-002 — Dirty-range tracking within mapping windows — CLOSED-VERDICT: reappraised — D-001 evidence sufficient, no separate defect
- **Domain**: E/C · **Type**: Performance optimization · **Priority**: P2 · **Status**: Rejected-with-evidence 2025-12-09 — scope subsumed: minimal2 eliminated per-window msync at ordering points entirely (the cost E-002 was gated to reduce); residual plaintext msync exists only in legacy reference mode. Encrypted writeout-volume reduction remains theoretically valid but post-PATCH-0010 encrypted cost is dominated by crypto work + essential barriers, not sync ranges; the dirty-range bookkeeping complexity (hottest path) is not justified by remaining measurable waste. Reopen only if post-C-006 calm-machine measurements show window-granularity writeback as a top-3 cost
- **Dependencies**: C-002/C-003 landed + residual-writeout measurement (D-001) proving write amplification within windows is material · gate: measurement-driven
**Problem**: writeout/sync granularity is whole windows; within-window dirty tracking could shrink writeout and sync ranges — but adds bookkeeping complexity to the hottest path.
**Evidence**: hook points already exist via encryption write-barrier interception machinery (research noted) — implementation leverage available IF justified.
**Direction**: ONLY proceed if D-001 shows window-granularity waste dominates residual cost after C-tasks. Prototype measurement first.
**Complexity**: High · **Risk**: High · **Confidence**: Hypothetical
**Acceptance**: explicit measurement gate passed or task rejected with data.
**DoD**: verdict + implementation if justified.

──────────────────────────────────────────────────────────────
### E-003 — mmap vs pread read-path comparison — CLOSED (Linux): mmap 5-8× faster; architecture validated: ../research/audits/E-003-mmap-vs-pread-linux.md
- **Domain**: E/H · **Type**: Investigation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002 · **Platforms**: Linux/Android primary (mmap fault costs highest); macOS comparison
**Problem**: reads go through mmap+page faults (major/minor fault costs, TLB pressure, unpredictable latency under memory pressure) vs pread-based designs (SQLite-style cache). Realm committed to mmap architecturally, but hot-path read cost unmeasured — informs whether any read-path mitigation (locking windows, readahead hints) is worthwhile.
**Direction**: measure read-latency distribution cold/warm/under-pressure; compare against pread microreference; verdict on targeted mitigations (not architecture change).
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: latency distributions published; verdict recorded.
**DoD**: report + verdict.

──────────────────────────────────────────────────────────────
### E-004 — Memory-pressure behavior and mapping invalidation — LINUX-LEGS-CLOSED: medians resilient, tails degrade 4-6x, crash consistency 40/40 under pressure: ../research/audits/E-004-memory-pressure-linux.md — device legs (jetsam/f2fs) remain blocked
- **Domain**: E/M · **Type**: Investigation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002 · **Platforms**: iOS/Android
**Problem**: under memory pressure, OS reclaims clean mmap pages freely but dirty/unwritten realm pages interact with commit protocol; does realm respond to memory warnings (cache trimming, window shrinking)? App suspension with dirty mappings unaudited.
**Direction**: device testing under induced memory pressure; audit invalidation paths (mapping teardown on window reuse); document behavior; spawn fixes if corruption or pathological fault-storm found.
**Complexity**: Medium · **Risk**: Low · **Confidence**: Hypothetical
**Acceptance**: behavior matrix documented; defects spawned.
**DoD**: report + spawned tasks if any.

═══════════════════════════════════════════════════════════════
DOMAIN H — QUERY EXECUTION & INDEXING
═══════════════════════════════════════════════════════════════
(Note: domain unresearched before this backlog — tasks are characterization-first.
Do not implement query optimizations before H-001 evidence exists.)

──────────────────────────────────────────────────────────────
### H-001 — Query performance baseline and hotspot profiling — MACOS-LEGS-COMPLETE 2025-12-09: ../research/audits/H-001-and-L-001-closures.md — crossover quantified 10k/100k/1M (string index value 4.6x→26.5x→296x); CPU ranking: cluster traversal > boundary crossings > aggregation > predicate logic; second-platform leg remains host-blocked
- **Domain**: H/I · **Type**: Benchmarking + investigation · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002 harness pattern (reuse) · **Platforms**: macOS+Android+Linux minimum · **Parallelization**: independent — **IN PROGRESS 2025-12-09**: macOS leg COMPLETE for 10k+100k fixtures ../research/audits/H-001-query-baseline.md — crossover quantified: string-index value 4.6x->26.5x, numeric 1.1x->1.9x; worst scan shape 0.3ms@100k; 1M leg + Android/Linux legs + CPU-profile ranking pending (platform-host-blocked)
**Problem**: zero quantitative knowledge of query execution costs in realm-js: per-record evaluation engine (ParentNode tree in query_engine.hpp, virtual find_first_local per node), no query compilation evidence, unknown index utilization in practice, unknown sort/aggregate/link-traversal costs. Without this baseline all H-domain work is guesswork.
**Evidence**: query engine structure confirmed (query_engine.hpp:109-2337 — tree-walking evaluator with per-node virtual dispatch; search-index usage branches exist L253/L591); but no measurements anywhere.
**Source refs**: `query_engine.hpp` ParentNode/IntegerNode/OrNode/NotNode hierarchies; `query_expression.hpp` (4676 lines — expression evaluation machinery); `parser/` query parsing; object-store `results.cpp` materialization/sorting.
**Attention**: virtual dispatch cost per node per record; index vs scan decision paths; string operations (case-insensitive historically bypasses indexes); backlinks traversal; sort materialization copies.
**Objective**: workload suite covering: indexed equality, non-indexed scan, range queries, string contains/beginsWith (case sensitive+insensitive), link/list traversal, sorted results, aggregation, deeply chained predicates, OR-heavy queries. Measured latency distributions + CPU profiles (Instruments/perf) → hotspot ranking published.
**Direction**: extend Q-002 harness with query workloads on fixture datasets (10K/1M objects); profile with platform profilers; produce ranked hotspot list.
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: baseline numbers + ranked hotspots + at least 2 platform runs; spawned optimization tasks for top hotspots (or documented evidence they're already optimal).
**DoD**: report + spawned tasks + baseline recorded.

──────────────────────────────────────────────────────────────
### H-002 — Query construction/reuse cost — CLOSED 2025-12-09: verdict ../research/audits/H-002-construction-cost.md — construction ~70% of repeated-query cost (10.2us parse vs 4.5us eval) BUT binding cache REJECTED: live-Results pattern is correct existing mitigation; dynamic-predicate case amortizes fine; documentation guidance outcome
- **Domain**: H/J · **Type**: Investigation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: H-001
**Problem**: JS `filtered()` chains construct queries per invocation — parser cost, query object construction cost, and reuse patterns uncharacterized. Realm JS apps often re-filter per render.
**Direction**: measure parse+construct vs execute split; evaluate query-caching viability at binding level (keyed by predicate string+args hash); implement only if construction share is material (>20% of repeated-query cost).
**Complexity**: Medium · **Risk**: Low-Medium · **Confidence**: Hypothetical
**Acceptance**: measured verdict.
**DoD**: verdict + implementation if justified.

──────────────────────────────────────────────────────────────
### H-003 — Index utilization gap analysis — CLOSED 2025-12-09: matrix ../research/audits/H-003-index-gaps.md — CORRECTION: CI equality uses index fine (17x vs scan, folklore false); CONTAINS inherently scan-only; no unjustified impactful gaps; link/backlink legs folded into H-001 extensions
- **Domain**: H · **Type**: Investigation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: H-001
**Problem**: which query shapes silently ignore existing indexes (case-insensitive strings, certain link traversal, OR across indexed columns)? No documentation of index-effective shapes for app developers.
**Direction**: systematic matrix: operation × indexed/not × data type → measure + explain; publish index-effectiveness guide; spawn core fixes only where gaps are unjustified AND impactful per H-001 workload realism.
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: matrix published; gaps triaged.
**DoD**: guide + spawned tasks if any.

──────────────────────────────────────────────────────────────
### H-004 — Live-results re-evaluation granularity — CLOSED 2025-12-09: verdict ../research/audits/H-004-reevaluation.md — version-gated skipping already provides granularity (L-002); re-eval cost 32-209us at 100k scaling with match count; incremental maintenance REJECTED as unjustified; listener-count is the risk multiplier
- **Domain**: H/L · **Type**: Investigation · **Priority**: P3 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: H-001, L-001
**Problem**: on change notification, live Results re-run — full query re-execution vs incremental maintenance unknown granularity. For large result sets in list UIs, re-query cost per commit may dominate frame budget.
**Direction**: measure re-evaluation cost scaling with result size + listener count; document; incremental-evaluation research only if proven dominant.
**Complexity**: Medium · **Risk**: Low · **Confidence**: Hypothetical
**Acceptance**: scaling curves + verdict.
**DoD**: report + verdict.

═══════════════════════════════════════════════════════════════
DOMAIN I — MEMORY & CPU EFFICIENCY
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### I-001 — Native allocation profiling baseline — CLOSED 2025-12-09: ../research/audits/I-001-I-002-closures.md — freelist bookkeeping dominates write path (~23% frames), malloc minor (~2%); allocator-swap direction rejected
- **Domain**: I · **Type**: Investigation · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002 · **Platforms**: macOS+Linux minimum · **Parallelization**: independent
**Problem**: no knowledge of native allocation behavior in CRUD/query/commit hot paths: temporary buffers per operation, per-commit allocations in writeout, string/binary conversion copies, object-accessor materialization. malloc pressure also drives fragmentation and GC-like pauses in long-running apps.
**Direction**: profile with Instruments Allocations/heaptrack/valgrind-massif across Q-002 workloads; rank allocation sites by count and bytes; spawn targeted fixes for top offenders (task-spawning, not scope creep).
**Attention**: encryption buffer allocation patterns (cross-ref G-003); binding type-conversion temporaries (cross-ref J-001); per-query temporaries (cross-ref H-001).
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: ranked allocation-site report; top-3 sites either fixed via spawned tasks or justified.
**DoD**: report + spawned tasks.

──────────────────────────────────────────────────────────────
### I-002 — SIMD/architecture audit of hot loops — CLOSED-REJECTED 2025-12-09: memcpy already libSystem-NEON; query vectorization is upstream-scale rewrite whose ceiling (2-4x scan) is dwarfed by correct index usage (13-296x per H-001)
- **Domain**: I · **Type**: Investigation · **Priority**: P3 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: H-001 + I-001 evidence of CPU-bound hot loops
**Problem**: array search/comparison loops in query evaluation and array_with_find may lack SIMD utilization on ARM64/x86-64; but no evidence CPU-boundness yet.
**Direction**: only after profiling evidence; audit hot loops for vectorization (compiler auto-vec failures, manual NEON/SSE paths); measure.
**Complexity**: Medium · **Risk**: Low · **Confidence**: Hypothetical
**Acceptance**: verdict per loop; implementations measured.
**DoD**: report + verdict.

═══════════════════════════════════════════════════════════════
DOMAIN J — NATIVE BINDINGS & JAVASCRIPT APIs
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### J-001 — JSI/Node binding boundary-overhead — NODE-LEG CLOSED 2025-12-09: ../research/audits/J-001-boundary-cost.md — 58-153ns/property-access = 65-170x plain-JS; boundary CONFIRMED dominant for object-heavy reads; bulk-transfer is highest-leverage direction; RN legs host-blocked; follow-up: audit existing bulk paths before new API work
- **Domain**: J/I · **Type**: Benchmarking + investigation · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002 pattern; NOT dependent on core fork (binding-only measurement possible) · **Platforms**: RN (iOS+Android) + Node · **Parallelization**: independent
**Problem**: object property access in realm-js crosses JS↔native per property; object wrapping machinery (ClassMap/JSONCacheMap in src/) cost unknown; property-reads perf test exists but shallow. For object-heavy UIs, boundary cost may dominate query cost — unknown until measured.
**Evidence**: existing `integration-tests/performance-tests/property-reads.ts` is the only probe; binding generated from templates jsi.ts (1132 lines)/node.ts (950).
**Source refs**: `packages/realm/bindgen/src/templates/`; `src/binding/`; `src/ClassMap.ts`, `src/JSONCacheMap.ts`.
**Attention**: per-access boundary crossing count; object wrapper caching effectiveness; string conversion (UTF-8/UTF-16) copies; accessor materialization granularity.
**Objective**: measured cost model: per-property-access, per-object-materialization, per-collection-element access, per-primitive-type conversion — on RN-device + Node; ranked boundary-cost hotspots.
**Direction**: microbenchmarks targeting each crossing type + profiling (RN profiler + native sampling); publish cost model.
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: cost model published; boundary hotspots ranked; spawned tasks for material hotspots.
**DoD**: report + spawned tasks or justification of adequacy.

──────────────────────────────────────────────────────────────
### J-005 — Bulk extraction API (plainValues) — SHIPPED 2025-12-09: verdict ../research/audits/J-005-verdict.md — single-crossing extraction 1.4-1.8x across shapes, full type parity, 10/10 suite; design-spec 5-10x estimate CORRECTED by measurement (conversion dominates both paths); typed-array fast path rejected for v1; object-links excluded by inherent per-object resolution cost

### J-002 — Bulk-operation API feasibility — VERDICT-DEFERRED 2025-12-09: ../research/audits/J-002-bulk-insert-verdict.md — boundary share 41% of ingestion cost => 1.2-1.6x ceiling (not 10-1000x); implementation deferred behind production need; writeAsync batching is the correct first lever today
- **Domain**: J/B · **Type**: Investigation · **Priority**: P2 · **Status**: Pending
- **Dependencies**: J-001 cost model
**Problem**: batch operations (bulk insert/update/delete) currently iterate per-object across the boundary; amortized bulk APIs could reduce crossings 10-1000× for ingestion workloads — if boundary cost is proven material.
**Direction**: design evaluation only after J-001 evidence: candidate shapes (bulk-create from POJO arrays, batch property writes); prototype highest-value one; measure.
**Complexity**: Medium · **Risk**: Low · **Confidence**: Hypothetical
**Acceptance**: verdict with data; implementation if justified.
**DoD**: verdict + implementation or rejection.

──────────────────────────────────────────────────────────────
### J-003 — Zero-copy binary/string transfer audit — CLOSED-REJECTED 2025-12-09: ../research/audits/J-003-zero-copy-closure.md — copy confirmed linear (string 2x binary = UTF8 transcoding); zero-copy architecturally blocked without freeze machinery (absent in this branch per D-003)
- **Domain**: J/I · **Type**: Investigation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: J-001
**Problem**: binary data (ArrayBuffer) and large strings cross the boundary — copy behavior per type unknown; potential zero-copy paths (JSI ArrayBuffer backing store sharing) unaudited.
**Direction**: audit conversion paths in binding; measure copy costs at size gradients; implement zero-copy where safe (lifetime constraints — realm data is version-pinned, mutation semantics!) with correctness analysis.
**Correctness constraints**: zero-copy must not expose mutable-live versioned data incorrectly; snapshot semantics preserved.
**Complexity**: Medium-High · **Risk**: Medium · **Confidence**: Hypothetical
**Acceptance**: audit + measured verdict; implementation with correctness proof if justified.
**DoD**: verdict + implementation or rejection.

──────────────────────────────────────────────────────────────
### J-004 — JS-thread blocking audit beyond commits — CLOSED: ../research/audits/J-004-js-thread-blocking.md
- **Domain**: J/K · **Type**: Investigation · **Priority**: P2 · **Status**: Completed 2025-12-09 — report ../research/audits/J-004-js-thread-blocking.md; findings: sorted-large-query 14.7ms/frame worst shape, opens 17-18ms (async API exists), spawned B-006 frozen-handoff design + H-005 limit-pushdown candidate
- **Dependencies**: none beyond repo access · **Platforms**: RN primary
**Problem**: writeAsync solves commit blocking, but queries/first-materializations/object-graph traversals of large datasets also execute synchronously on JS thread. Which operations can legitimately move off-thread (thread-confined Realm instances, background queries + frozen handoff) is unexamined as an API-design question.
**Direction**: measure worst-case JS-frame blocking for realistic operations; evaluate frozen-results handoff pattern viability (ThreadSafeReference exists in object-store); produce API recommendation.
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: blocking-budget table + API recommendation; spawned design tasks if warranted.
**DoD**: report + recommendation.

═══════════════════════════════════════════════════════════════
DOMAIN K — CONCURRENCY & SCHEDULING
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### B-006 — Off-thread query handoff API — DESIGN CLOSED 2025-12-09: verdict ../research/audits/B-006-async-query-design.md — feasible with existing ThreadSafeReference (no freeze needed); conditional-prototype: implement only if measurement matrix shows irreducible worst-frame shapes; narrow to sortedAsync if pursued
- **Domain**: B/J · **Type**: API design + implementation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: J-004 verdict (done); worker-thread model decision per platform · **Complexity**: Medium · **Risk**: Medium (API surface) · **Confidence**: Estimated
**Problem**: sorted/large query evaluation blocks JS thread up to ~1 frame per evaluation at 20k scale (J-004). No first-class way to move query evaluation off the UI thread despite object-store ThreadSafeReference machinery existing and being plumbed for realm handoff already.
**Direction**: design `queryAsync` ergonomics: evaluate on worker-bound realm instance, freeze results, hand back ThreadSafeReference, import frozen on requester. Decide worker ownership model (realm-js-managed pool vs host-provided). Verify frozen-import cost << re-evaluation cost. RN feasibility via JSI workers documented honestly.
**Acceptance**: design doc + prototype measurements showing blocking elimination for the 14.7ms sorted shape; API review.
**DoD**: merged API or documented rejection.

### K-001 — Write-lock hold-time and contention characterization — CLOSED-VERDICT: ../research/audits/K-001-write-lock-hold-time.md
- **Domain**: K/B · **Type**: Investigation (instrumentation-heavy) · **Priority**: P1 · **Status**: Structural verdict complete 2025-12-09 — report ../research/audits/K-001-write-lock-hold-time.md; verdict: durability-off-critical-section already delivered by B-001, residual serialization inherent to single-writer design (rejected as out-of-scope architectural change); histogram measurement deferred to Q-004, not dropped
- **Dependencies**: Q-002, O-001 · **Platforms**: all · **Parallelization**: independent
**Problem**: single-writer-per-file architecture: the write mutex is held for the entire transaction including durability waits (in sync-commit mode). Hold-time distribution under realistic workloads unknown — yet it bounds achievable write concurrency and interacts with B-001's batching (which moves durability off the write path). Also: interprocess write arbitration cost unmeasured.
**Evidence**: mutex scope visible in db.cpp/shared_realm.cpp commit flow [R01]; magnitudes unknown.
**Attention**: critical-section decomposition (user-callback time vs writeout vs sync rounds); lock-free reader claims verification; writer starvation under reader churn.
**Objective**: hold-time histograms per workload + decomposition by phase; quantified headroom for concurrency improvement; verdict whether further concurrency work justified beyond B-001.
**Direction**: instrument mutex acquire/release + phase timestamps; measure under Q-005 realistic workloads.
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: decomposition published; verdict on additional concurrency tasks.
**DoD**: report + verdict.

──────────────────────────────────────────────────────────────
### K-002 — Notifier wakeup efficiency — CLOSED 2025-12-09: consolidated into L-001 (see ../research/audits/K-002-notifier-wakeup.md); single-process dominance makes wake-all a non-cost in practice (cross-process wake amplification)
- **Domain**: K/L · **Type**: Investigation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-001 · **Platforms**: all; multi-process scenarios primary
**Problem**: source FIXME (realm_coordinator.cpp:757-762): waking notifier workers wakes workers of ALL processes — wake amplification scaling with process count; spurious-wakeup handling cost also uncharacterized.
**Direction**: audit ExternalCommitHelper signaling per platform; measure wakeup counts under multi-process test; evaluate targeted-signaling feasibility; implement only if amplification proven material.
**Complexity**: Medium · **Risk**: Medium (interprocess machinery) · **Confidence**: Source-Verified FIXME exists; impact Hypothetical
**Acceptance**: wakeup-scaling curve; verdict.
**DoD**: report + implementation or rejection.

──────────────────────────────────────────────────────────────
### K-003 — Thread-priority/QoS audit — CLOSED (macOS+Linux audit legs): uniform priorities confirmed both platforms, no tuning justified: ../research/audits/K-003-qos-audit.md — device leg residual
- **Domain**: K · **Type**: Investigation · **Priority**: P3 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: B-001 (async commit threads become user-visible latency path)
**Problem**: helper threads executing durability work inherit default priorities; on mobile, priority inversion against UI-thread workload possible; QoS hints unexamined.
**Direction**: audit thread creation priority/QoS settings in object-store util; device-test inversion scenarios; implement QoS tuning if inversion demonstrated.
**Complexity**: Low-Medium · **Risk**: Low · **Confidence**: Hypothetical
**Acceptance**: audit + verdict.
**DoD**: report + tuning if justified.

═══════════════════════════════════════════════════════════════
DOMAIN L — NOTIFICATIONS & REACTIVE PROCESSING
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### L-001 — Notification pipeline cost baseline — INITIAL-LEG 2025-12-09: commit-to-callback latency p50 0.67ms / min 0.46ms simple single-listener shape (bench/l001-notify.mjs); sub-ms delivery confirms pipeline not inherently latcent; SCALING-COMPLETE: distinct-notifier matrix near-flat (1→30 listeners: 0.97→1.31ms all-delivered) — fixed pipeline floor dominates, diff computation cheap; storm characterization COMPLETE: zero coalescing (51 callbacks/50 commits), correct final state, no backlog at realistic rates — L-001 fully closed
- **Domain**: L · **Type**: Benchmarking + investigation · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002 pattern · **Platforms**: all · **Parallelization**: independent
**Problem**: per commit, collection notifiers compute changesets for every registered listener (collection_notifier machinery); scaling with listener count and result-set size unmeasured. RN apps register many listeners; notification storms during write bursts unquantified.
**Evidence**: pipeline structure confirmed (collection_notifier.cpp:560 lines — package_for_delivery merge logic, per-callback accumulated changes); cost unknown.
**Attention**: changeset computation cost vs diff granularity; coalescing effectiveness under rapid commits (merge logic exists — verify); delivery scheduling on JS thread; listener count scaling curve.
**Objective**: scaling curves (listeners × result size × commit rate) + storm behavior characterization + ranked cost centers.
**Direction**: extend harness with listener-matrix workloads; measure notification latency (commit→callback) and CPU share.
**Complexity**: Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: curves published; scaling limits documented; spawned tasks for material bottlenecks.
**DoD**: report + spawned tasks or adequacy justification.

──────────────────────────────────────────────────────────────
### L-002 — Changeset computation redundancy audit — CLOSED 2025-12-09: verdict ../research/audits/L-002-changeset-redundancy.md — dominant redundancy class already eliminated by per-table version tracking in-core; residual cross-listener sharing not justified (complexity in hottest pipeline); no new machinery
- **Domain**: L · **Type**: Investigation · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: L-001
**Problem**: potential redundant recomputation: multiple listeners on same query/collection each compute overlapping diffs; fine-grained object notifications vs collection diffs double-processing.
**Direction**: audit sharing of intermediate results across notifiers; measure redundancy ratio; implement shared-computation or improved coalescing only if redundancy proven.
**Complexity**: Medium-High · **Risk**: Medium · **Confidence**: Hypothetical
**Acceptance**: redundancy quantified; verdict.
**DoD**: report + implementation or rejection.

═══════════════════════════════════════════════════════════════
DOMAIN M — STARTUP, LIFECYCLE, MAINTENANCE
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### M-001 — Open/migration latency baseline — INITIAL-BASELINE CLOSED 2025-12-09: report ../research/audits/M-001-open-latency.md — first-open 18ms/reopen 16.8ms at 20k scale, fixed-cost dominance, async API is correct existing mitigation; migration-scaling measurement folded into V-001 matrix
- **Domain**: M · **Type**: Benchmarking · **Priority**: P2 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: Q-002 pattern · **Platforms**: mobile primary
**Problem**: app-startup cost of Realm.open() — schema validation, schema comparison, file setup, memory mapping warmup, migration execution scaling — unmeasured; affects mobile cold-start budgets.
**Direction**: measure open latency vs schema complexity × file size × migration distance; identify dominant phases; spawn targeted fixes if material.
**Complexity**: Low-Medium · **Risk**: Low · **Confidence**: n/a
**Acceptance**: latency decomposition published; verdict.
**DoD**: report + spawned tasks or adequacy.

──────────────────────────────────────────────────────────────
### M-002 — Mobile suspension/background commit-in-flight audit
- **Domain**: M/P · **Type**: Investigation · **Priority**: P2 · **Status**: Ready
- **Dependencies**: Q-001 · **Platforms**: iOS/Android
**Problem**: app suspension mid-commit or during async durability window — behavior unaudited: file-protection class interaction (iOS), background-time expiry risk to commit completion, SIGKILL-style termination mid-batch correctness (should be safe by protocol — but untested end-to-end on device).
**Direction**: device testing with suspension injection; audit file-protection entitlements handling in realm-js; document guarantees; spawn fixes if gaps.
**Complexity**: Medium · **Risk**: Low · **Confidence**: Hypothetical
**Acceptance**: behavior documented; defects spawned.
**DoD**: report + spawned tasks.

═══════════════════════════════════════════════════════════════
DOMAIN N — BUILD & DISTRIBUTION
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### N-001 — Compiler optimization/LTO audit of production builds — CLOSED: ../research/audits/N-001-N-002-build-audit.md
- **Domain**: N · **Type**: Investigation · **Priority**: P2 · **Status**: Initial audit complete 2025-12-09 — report ../research/audits/N-001-N-002-build-audit.md; key findings: dev-loop is Debug-build (all session absolute numbers inflated — V-001 must use release), LTO never configured (2-10% potential, measurement-gated on release rebuild); measurement continuation folded into V-001/Q-004
- **Dependencies**: Q-001, Q-002 · **Platforms**: all
**Problem**: optimization flags/LTO state of shipped realm-core+bindings unaudited; potential free performance (LTO typically 2-10% on hot C++) or missed debug-info/UB-hardening trade-offs.
**Direction**: audit CMake/binding.gyp effective flags per platform per build type; experiment LTO on/off measured on Q-002 suite; apply justified improvements.
**Complexity**: Low-Medium · **Risk**: Low-Medium (build-system churn) · **Confidence**: Hypothetical
**Acceptance**: flags matrix documented; LTO verdict with measurements.
**DoD**: verdict + build changes if justified.

──────────────────────────────────────────────────────────────
### N-002 — Binary-size audit — CLOSED: ../research/audits/N-001-N-002-build-audit.md — release binary -72%
- **Domain**: N · **Type**: Investigation · **Priority**: P3 · **Status**: Initial audit complete 2025-12-09 — report ../research/audits/N-001-N-002-build-audit.md; debug binary 32.4MB non-representative, symbol visibility already tight (78 exports); representative measurement blocked on release+cross-platform matrix (V-001/Q-001 dependent), reduced-scope open
- **Dependencies**: Q-001
**Problem**: binary size contribution of realm to mobile apps unmeasured; dead-code stripping, symbol visibility, sync-vs-nonsync code inclusion unaudited — affects app-store size budgets.
**Direction**: measure per-arch slice sizes; audit symbol visibility; evaluate dead-stripping; implement easy wins only.
**Complexity**: Low · **Risk**: Low · **Confidence**: Hypothetical
**Acceptance**: size breakdown + verdict.
**DoD**: report + easy wins or rejection.

═══════════════════════════════════════════════════════════════
DOMAIN V — FINAL INTEGRATION & VERIFICATION
═══════════════════════════════════════════════════════════════

──────────────────────────────────────────────────────────────
### V-001 — Final integration, full-matrix verification, and baseline comparison — CLOSED: macOS capstone + Linux expansion addendum: ../research/audits/V-001-final-audit.md
- **Domain**: all · **Type**: Final verification · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Dependencies**: all P0/P1 implementation tasks · **Platforms**: all · **Parallelization**: terminal — sequential after implementation waves
**Objective**: integrated fork with all landed improvements passes: full existing test suites (core + object-store + realm-js integration tests), Q-003 crash matrix on all platforms, Q-004 regression gates green, final benchmark comparison vs baseline-v1 published, compatibility validation (old files open, mixed-version behavior documented).
**Implementation checklist**: [ ] integration branch assembled [ ] full test suites green all platforms [ ] crash matrix full green [ ] benchmark final-vs-baseline report published with per-workload deltas [ ] file-format backward compat verified (open pre-fork files; downgrade behavior documented) [ ] API compat verified [ ] documentation complete (PATCHES docs, migration notes, flag references) [ ] rollback procedures validated per-patch.
**Acceptance criteria**: zero correctness regressions; documented performance improvements per domain with evidence; zero unexplained regressions >5% p50 / >10% p99 on any workload.
**Complexity**: High · **Risk**: Medium · **Confidence**: n/a
**DoD**: report + sign-off matrix + release-candidate tag.

──────────────────────────────────────────────────────────────
### M-003 — Cross-process crash-recovery stall investigation (macOS first) — CLOSED-RESOLVED: ../research/audits/M-003-resolution.md — harness artifacts, no database defect
- **Domain**: M/K · **Type**: Investigation · **Priority**: P2 (downgraded session 3: intermittent reproduction, data integrity proven perfect in all completed recoveries — liveness edge only) · **Status**: CLOSED 2025-12-09 — misdiagnosis unravelled: 3 layered harness artifacts (event-loop liveness, pipe truncation, acked-init); NO database defect ever existed. Post-fix matrix 12/12 PASS both protocols. Report: ../research/audits/M-003-resolution.md
**Problem**: reopening a Realm file whose writer process was SIGKILLed mid-write exhibits extreme recovery-time variance: observed 83ms (fast), 6s, 12s, and >45s (10 successive harness trials ALL exceeded 45s under write-heavy kill, while bash-spawned manual repros recovered in 83ms-6s). Unresolved whether harness artifact (zombie/pid-liveness/notify-pipe interaction) or genuine deadlock-prone recovery path. If real: every mobile crash-restart risks multi-second UI stall or worse — a correctness-of-liveness issue.
**Evidence**: bench/results/crash-*.json (session 2); research/audits/crash-recovery-notes.md CR-2/CR-3.
**Direction**: (1) instrument verify-child with stage timing (open vs first-access); (2) sample/stack-trace hung verifier (lldb sample) — determine exact wait point (shared-mem mutex spin? commit-helper pipe? notifier?); (3) inspect interprocess dead-peer detection on macOS (pthread shared mutex without robust attr — how is death detected? pid liveness? heartbeat? timeout constants); (4) discriminate harness artifact vs defect by reproducing with detached (non-child) writer processes.
**Acceptance**: root cause named with source refs; if defect → spawned fix task with severity; if artifact → harness corrected and documented.



### P-011 — Node process event-loop liveness after Realm.close() — CLOSED-CHARACTERIZED: ~35s natural teardown, upstream trait, harnesses fixed
- **Domain**: J/K · **Type**: Correctness/usability fix · **Priority**: P3 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Platforms**: Node.js (all OS) · **Dependencies**: none · **Complexity**: Low-Medium · **Risk**: Low · **Confidence**: Source-Verified behavior
**Problem**: opening then closing a Realm in a Node process leaves the event loop referenced — process never exits without explicit process.exit(). Upstream-known behavior; crash-independent (verified by M-003 bisect: bare open+close reproduces deterministically). CLI tooling/scripts must force-exit, a usability trap.
**Direction**: identify the referencing object (scheduler registration, external reference, or uv handle held by core teardown); release/unref on close() if architecturally safe; verify no regression in long-running apps (must not prematurely teardown while open).
**Acceptance**: node process exits naturally after open+close+gc; upstream behavior comparison documented.
**DoD**: patch + test or documented rejection with mechanism.

### P-010 — Async-path sync-failure robustness (spawned from B-001 validation) — CLOSED 2025-12-09: ../research/audits/P-010-closure.md — write-mutex wedge root-caused by tracing (mid-loop release + microtask-drain interleaving), PATCH 0012 validated 13/13 injection matrix + 7/7 regression
- **Domain**: P/B · **Type**: Correctness defect · **Priority**: P1 · **Status**: Completed (heading authoritative; field sync 2025-12-10)
- **Evidence**: bench/test-wa-syncfail.mjs + REALM_FAIL_SYNC_AT injection (PATCH 0004 hook):
  at count=8: `WrongTransactionState: Not a write transaction` uncaught -> abort;
  count=12/14: `std::system_error msync() failed (injected)` uncaught -> abort;
  count=10: error reached completion callback but process still reported uncaught exception.
  Injected msync failure during writeout synchronization surfaces INSIDE run_writes on the
  caller thread mid-batch, and the async recovery path does not restore transaction state
  (contrast P-008 which fixed the SYNC commit path only).
**Problem**: sync failure in async commit mode can terminate the process or corrupt transaction
state instead of delivering error to completion callbacks as designed. Affects writeAsync users
and all SDK async machinery users on defective/full storage.
**Direction**: trace exception propagation through run_writes/async_commit_transaction/
complete_async_commit for failures at (a) writeout sync inside in-memory commit, (b) final
batch sync on helper thread, (c) header write/selector flip. Apply P-008-style recovery to
the async path; ensure helper-thread sync failure can never escape noexcept boundaries.
**Dependencies**: P-008 (done, pattern reference) · O-001 injection hooks (done)
**Acceptance**: injection matrix at all sync points -> error delivered to callbacks, process
survives, subsequent writes either work or fail cleanly, close+reopen recovers.
