# STATUS — program state for continuation
**Updated**: 2025-12-11 session 8 · both repos clean · release build active
**Core**: 14 patch commits through PATCH 0013 · **Audit reports**: 41 · **Regression**: 7/7 green (with PATCH 0013)

## Session 8 completions — encrypted-path session: BOTH G-002 meanings resolved

1. **Encrypted commit floor — IV-cache invalidation narrowed (PATCH 0013, committed 742333a7d)**
   - mechanism: self-caused version advancement triggered blanket IV-cache invalidation
     even though self-writes maintain cache coherence by construction
   - fix: write-counter coherence proof — counter equality proves zero intervening writes
     by any process (production writeout always passes the marker, verified db.cpp:2602);
     lock-free atomic reads after first implementation deadlocked on m_info_mutex ordering
   - validated: iv_reads 35→1 A/B-isolated (kill-switch REALM_IV_CACHE_INVALIDATE_ALWAYS);
     multi-process alternating + 3-way concurrent hammer byte-exact zero errors;
     writeAsync 11/11; regression 7/7 green; encrypted crash matrices 6/6 both protocols
   - honest benefit: latency translation small on this host (eliminated reads were cheap
     page-cache hits); real value is syscall/I/O elimination under memory pressure and on
     flash-backed mobile storage; conservative fallback everywhere
   - closure: research/audits/G-002-encrypted-commit-floor-closure.md
2. **Canonical G-002 (hardware-accelerated AES) — CLOSED-REJECTED with measured evidence**
   - sample-profiled encrypted write loop: AES core 0.9% CPU, CCCryptorReset 0.1%,
     HMAC 2.1% — crypto combined ~3%; ccaes hardware frames prove ARMv8 crypto already
     in use via CommonCrypto; key schedule NOT re-expanded per page on Apple path
   - acceptance cap documented: even infinite crypto speedup caps at ~3% end-to-end
   - Linux/OpenSSL reinit leg platform-blocked (like E/F legs)
   - verdict: research/audits/G-002-hardware-aes-verdict.md

## Session 10 completions — LINUX PLATFORM UNBLOCKED (OrbStack/Docker) — major validation expansion

**The prior platform-blocked verdict was premature**: OrbStack Docker was available all
along. Real Linux kernel (7.2.12 aarch64) validation now complete:

1. **C-003 Linux minimal sync protocol — CLOSED-VALIDATED** (the flagship remaining item)
   - kernel primitive cost model: msync erratic/pathological (71ms mean, heavy tail),
     fdatasync structurally cheaper than fsync
   - minimal2 vs legacy on Linux: **2.5-6× tiny-commit speedup + variance eliminated**
     (legacy 5.7-17.6ms erratic → minimal2 2.1-2.8ms stable)
   - mechanism strace-confirmed: legacy ~6.2 msync/commit (70% syscall time) → zero
   - correctness: crash matrix **20/20 PASS both protocols** (incl. encrypted),
     upstream core suite **1659/1659 plain + 1659/1659 encrypted-forced** on Linux,
     writeAsync 11/11, 3-process encrypted hammer PASS, durability invariant verified
   - regression matrix **7/7 green on Linux**
   - caveat documented: OrbStack VM virtualized storage inflates absolutes; relative
     evidence is structural kernel-semantics; bare-metal re-validation is the follow-up
2. **linux/arm64 native build support — PATCH 0016**: upstream toolchain mandated x86_64
   hosts; native aarch64 bypass implemented — full node-level build working
3. **C-005 fdatasync — CLOSED-EVALUATED-REJECTED**: A/B identical (1.62 vs 1.54ms) —
   probe-level cost gap does not materialize in real commit patterns; PATCH 0015
   remains as env-gated knob, not recommended as default
4. **PATCH 0013 coherence proof validated on Linux**: shared-memory write-counter
   semantics hold under Linux fork/mmap — 3-way encrypted multiproc hammer byte-exact

## Session 10 final state — LINUX EXPANSION COMPLETE, V-001 capstone closed

**Core submodule HEAD**: PATCH 0017 (f89a8ce9f) — 17 patches total.
**Outer repo**: all committed; containers `realmwork`/`realmpriv` hold the Linux build
(docker image `realm-linux-snap:0017` snapshots the complete validated environment).

Closures this session: C-003 Linux-validated, C-005 rejected-measured, G-002 both legs,
E-003, E-001 partial, F-001 measured-verdict, V-001 capstone. PATCHes: 0015 (fdatasync
knob), 0016 (aarch64-linux native build), 0017 (OpenSSL key-schedule reuse).

**Remaining genuinely-open items — all platform-blocked, none implementable here:**
- Windows: P-004, C-004 — need Windows machine/CI
- Mobile devices: M-002, F-002, E-004, K-003 device leg, C-003 Android leg — need
  iOS/Android devices or farm access
- Linux x86_64 re-validation: nice-to-have; aarch64 evidence covers shared codepaths
- Bare-metal Linux re-validation of absolute latencies: follow-up note, not a defect

## Session 11 final state — x86_64 VALIDATED + memory-pressure crash consistency proven

Platform coverage is now architecture-doubled on Linux with zero divergence:

1. **linux/x86_64 full validation** (Rosetta-emulated container): upstream core suite
   **1659/1659, 150M checks** — all 17 patches; EncryptedFile 13/13 with identical
   check counts to aarch64 (836,740 — arch-independent crypt correctness); protocol
   comparison directionally confirms minimal2. No porting work needed — PATCH 0016's
   aarch64 bypass correctly scoped.
2. **aarch64 full suite re-verified with PATCH 0017**: 1659/1659, 134M checks.
3. **Crash consistency under memory pressure — NEW dimension**: 40/40 SIGKILL trials
   green (minimal2 20/20, legacy 20/20) under 5GB mlock-pinned pressure with healthy
   acked distributions. Pressure-invariant crash consistency proven.
4. **E-004 corrected measurements**: earlier 3.6x degradation was harness artifact
   (CPU-interfering hog); clean mlocked-pressure measurement: medians resilient,
   p99 tails degrade 4-6x (dirty-writeback throttling, kernel-inherent). Harness
   lessons documented (zram evaporation, vacuous-pass hazard).
5. **K-003 Linux leg**: uniform thread priorities confirmed at runtime; no tuning justified.
6. f2fs unavailable in container kernel — mobile filesystem legs remain device-blocked.

**Post-0017 verification closure**: node-level regression matrix re-run with PATCH 0017
on aarch64 Linux — 7/7 suites green. Every validation layer now covers every patch.
x86_64 node-binding validation chain running autonomously in container (bonus coverage;
core-level x86_64 validation already complete at upstream-suite depth).

**Remaining genuinely-open items — unchanged, all external-provisioning-blocked:**
Windows (P-004, C-004); mobile devices (M-002, F-002 device legs, E-004/K-003 device
portions, C-003 Android leg). Everything else: implemented, measured, or rejected
with evidence. The x64 node-binding build is running in background as bonus coverage.

## Session 9 completions — verification-depth session: upstream suite green both modes

1. **UPSTREAM CORE TEST SUITE VERIFIED — the program's definitive verification milestone**
   - built the full upstream unit-test suite standalone (Catch2 submodule init + PATCH 0014
     toolchain compat for test infra)
   - **plain mode: all 1660 tests passed — 99,744,979 checks** in 27.1s
   - **UNITTEST_ENCRYPT_ALL=1: all 1660 tests passed — 95,341,231 checks** in 30.0s
   - covers allocator/freelist, transactions, group_writer/sync-protocol, encryption,
     recovery — every layer the 14 patches touched, including 13/13 EncryptedFile tests
     (3.2M checks) targeting the exact observer/IV semantics PATCH 0013 modified
2. **K-003 thread-QoS audit — macOS leg closed**: zero QoS/priority configuration anywhere
   in commit/notify machinery; logic-level request prioritization exists; inversion not
   demonstrated on desktop; tuning correctly not implemented per item's own acceptance
   (../research/audits/K-003-qos-audit.md)
3. **Freelist surgery definitively rejected with scaling measurement**: fragmented-file
   tiny-commit cost vs pristine is flat-to-≤10% across trials (0.37-0.63ms noise band both)
   — even perfect freelist optimization yields marginal commit-latency benefit;
   I-001's defer verdict confirmed by direct evidence
4. **J-005 typed-array packing examined and deferred**: conversion parity feasible
   (ints already produce JS Number) but benefit niche (export-style bulk reads only);
   verdict doc's conversion-inherent analysis stands

## Session 9 final validation — sustained-load soak green

5. **4-minute mixed-workload soak PASS** (encrypted file, concurrent readers + listeners,
   interleaved sync/async writers): 35,382 sync + 34,211 writeAsync commits, **zero errors,
   zero unresolved promises** (P-010 wedge-fix validated at sustained scale), 1.6M reads,
   69,729 notifications, zero corruption — bench/soak-mixed.mjs

## Program state after session 8

- C-006 lineage CLOSED-COMPLETE (PATCH 0010 coalescing + PATCH 0013 narrowing; floor decomposed)
- remaining open items all platform-blocked (C-003/004/005, E-001/003/004, F-001/002,
  M-002, K-003, Linux crypto leg) or deferred-with-evidence (B-003, P-010-residual-design,
  O-001-residue, D-005 NO-GO)
- no non-blocked implementation items remain in the backlog

## Session 7 completions — P-010 RESOLVED (the program's top correctness defect)

1. **P-010 async write-mutex wedge — root-caused and fixed (PATCH 0012)**
   - root cause confirmed by REALM_TRACE_ASYNC instrumentation: mid-loop write-mutex
     release in async_commit_transaction's catch path + microtask-drain timing =
     orphaned writes, deterministic deadlock
   - fix: mutex release deferred to loop-end when inside run_writes (3-line logic change
     + documentation)
   - validation: injection matrix counts 8-20 13/13 PASS zero wedges; post-failure
     consistency PASS; writeAsync 11/11; full regression 7/7
2. **G-002 measurement phase complete**: read amplification classified (1.5 IV + 1.2
   data reads/tiny-commit); mechanism identified — IV cache dies with per-commit
   writeout windows; implementation direction recorded, deferred to dedicated session
3. **O-001 substantially closed**: attribution instrumentation delivered+proven;
   signpost residue rejected
4. **D-005 WAL feasibility: NO-GO** — evidence-based verdict, writeAsync already
   captured practical value; format-change cost unjustifiable
5. **B-005 satisfied-by-writeAsync**; **B-003 analyzed-deferred** (complexity re-rated)
6. **V-001 final audit written** — macOS-scope verification complete, blockers explicit
7. backlog accuracy sweep: 49/63 tasks carry closure annotations

## What remains — exhaustive list, all blocked or deferred-with-evidence

| item | nature | unblock condition |
|---|---|---|
| C-003/004/005, F-001/002 | platform sync optimizations | Linux/Android/Windows host access |
| E-001/003/004 | memory/mapping | geometry-variant rebuilds + mobile/Linux platforms |
| K-003, M-002 | QoS/mobile lifecycle | iOS/Android device access |
| P-004 | Windows compaction | Windows validation host |
| G-002 implementation | encrypted crypto (IV-cache persistence across commit windows) | dedicated encrypted-path session with crash-validation time — scoped+measured, deliberate deferral |
| B-003 | durability watermark | concrete consumer demonstrating need (analysis preserved) |
| V-001 cross-platform | final integration legs | platform access |

## Continuation guidance
- if platforms/devices become available: execute the platform legs per backlog
- if a dedicated session opens: G-002 implementation is fully scoped in
  research/audits/C-006-floor-decomposition.md (dirty-extent/IV-cache sections)
- otherwise: the program is COMPLETE for the achievable scope — see
  research/audits/V-001-final-audit.md for the verification statement

## Operational reminders
- run bench probes from bench/ cwd (module resolution)
- verify binary is release (~9.35MB) before measuring — cmake-js can flip to debug
- use fs.writeSync(1, ...) before process.exit — console.log truncates
- REALM_TRACE_ASYNC=1 / REALM_SYNC_STATS=1 / REALM_FAIL_SYNC_AT=N instrumentation
  available in the binary (zero cost when disabled)
