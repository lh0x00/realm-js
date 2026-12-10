# Implementation Checklist — Realm Storage/Persistence Optimization
# Full execution tracker for plan 09-implementation-plan.md
# Constraints: all platforms · encryption in production · fork tolerated · STRICT durability mandatory
# Legend: [ ] todo · [~] in progress · [x] done · [!] blocked

═══════════════════════════════════════════════════════════════════════════════
W0 — INFRASTRUCTURE (gate for all subsequent work)
═══════════════════════════════════════════════════════════════════════════════

## W0.1 — Fork + build setup

- [ ] W0.1.1 Init realm-core submodule in workspace: `git submodule update --init packages/realm/bindgen/vendor/realm-core` (pin verify: HEAD == cccb3ca9e26ec452a29f2f0d4050d1e38b8a3d43, v14.14.0)
- [ ] W0.1.2 Create internal fork of realm-core; push base tag `v14.14.0-base`; repoint `.gitmodules` URL to fork
- [ ] W0.1.3 Create `PATCHES/` directory in fork root documenting per-patch rationale + validation evidence (format: `PATCHES/NNNN-name.md` per patch)
- [ ] W0.1.4 Verify macOS arm64 host build: `npm run build` in realm-js workspace (wireit full chain: realm, babel-plugin, integration-tests)
- [ ] W0.1.5 Verify Node.js binding builds and loads: run one integration test suite package successfully on macOS
- [ ] W0.1.6 Verify iOS build: build for simulator arm64 + document device (physical) build steps; record toolchain versions (Xcode, cmake, ninja)
- [ ] W0.1.7 Verify Android build: arm64 + x86_64 emulator; record NDK version, CMake flags
- [ ] W0.1.8 Verify Linux x86_64 build (docker or host); record distro/kernel
- [ ] W0.1.9 Verify Windows build; record MSVC version; note ETW tooling availability (WPR/WPA installed?)
- [ ] W0.1.10 Document toolchain matrix in `PATCHES/0000-toolchain-matrix.md` — versions, gaps, blockers per platform
- [ ] W0.1.11 Set up CI (or local script) building core+js for all target platforms on each fork commit

## W0.2 — Benchmark harness (measurement-first hard gate)

- [ ] W0.2.1 Create `packages/realm/benchmarks/` package skeleton (TS, builds with repo wireit)
- [ ] W0.2.2 Implement workload: single-object commits (1 object/commit, ~100B dirty)
- [ ] W0.2.3 Implement workload: small-commit stream (1000 commits × 1-16KB dirty, sequential)
- [ ] W0.2.4 Implement workload: large transactions (1/4/16/64MB dirty per commit)
- [ ] W0.2.5 Implement workload: bursty writes (10-commit bursts, idle gaps — mobile-realistic)
- [ ] W0.2.6 Implement workload: sustained writes 60s (tail-latency focused)
- [ ] W0.2.7 Implement workload: concurrent readers during writes (long-lived read transactions pinned)
- [ ] W0.2.8 Each workload runs encrypted + unencrypted variants (encryptionKey fixture)
- [ ] W0.2.9 Metrics collection: per-commit latency histogram (p50/p95/p99/p99.9), throughput, total time, file size growth
- [ ] W0.2.10 JS-thread blocking measurement: event-loop lag monitor (setTimeout drift) during write streams
- [ ] W0.2.11 macOS tracing recipe documented: `xctrace record --template 'File Activity'` + os_signpost points in binding (instrumentation patch, flag-guarded)
- [ ] W0.2.12 Linux tracing recipe: bpftrace one-liners for vfs_fsync_range/blkdev_issue_flush counting per commit; strace -c summary mode
- [ ] W0.2.13 Android tracing recipe: Perfetto config + simpleperf; document rooting/dev-build requirements
- [ ] W0.2.14 Windows tracing recipe: WPR profile + WPA analysis steps for FlushFileBuffers/FlushViewOfFile counting
- [ ] W0.2.15 Runner automation: single command produces JSON result artifact per platform+config; committed results dir structure `benchmarks/results/<date>/<platform>/`
- [ ] W0.2.16 **BASELINE LOCKED**: run full matrix on unmodified fork on macOS + Linux + Android (min 3 platforms), store as `baseline-v1` — this is the mandatory reference for all later gates

## W0.3 — Crash-consistency harness v1

- [ ] W0.3.1 Inventory existing injection points: `SimulatedFailure::group_writer__commit` and related in group_writer.cpp/db.cpp — document gaps
- [ ] W0.3.2 Add injection points (test-only, #ifdef REALM_DEBUG or test build): after data writeout, before/after barrier 1, after inactive-slot top_ref write, after selector flip, before/after barrier 2
- [ ] W0.3.3 Add injection points in encrypted flush path: between IV write and ciphertext write per page batch (needed for FIX-1 validation later)
- [ ] W0.3.4 Implement kill-and-recover test driver: fork child process writing commit stream with injection at point P; kill -9 at trigger; parent reopens file and validates
- [ ] W0.3.5 Recovery invariant assertions: file opens cleanly; header selector consistent; top_ref tree valid; version is N or N-1 never partial; all objects of last durable commit either fully present or fully absent
- [ ] W0.3.6 Encryption invariant: every reachable page passes HMAC authentication after recovery
- [ ] W0.3.7 Automate: matrix runner over injection points × encrypted/unencrypted × commit sizes; output pass/fail report
- [ ] W0.3.8 Baseline run on unmodified fork — establish green baseline (document any pre-existing failures honestly; do not fix-forward silently)

═══════════════════════════════════════════════════════════════════════════════
W1 — ENCRYPTION CORRECTNESS + EFFICIENCY (live production exposure — first)
═══════════════════════════════════════════════════════════════════════════════

## W1.1 — FIX-1: IV/ciphertext write-ordering barrier

- [ ] W1.1.1 Re-read exact current code: `AESCryptor::write` (~encrypted_file_mapping.cpp:570-598), `do_flush` (~L924), `do_sync` (~L959); map call chain from MapWindow::flush → EncryptedFileMapping::flush → do_flush → cryptor.write
- [ ] W1.1.2 Write design note in PATCHES: two-pass flush — pass A writes all IV-table entries for dirty pages of the round; ordering barrier (fsync/F_BARRIERFSYNC per platform — reuse File::barrier()); pass B writes ciphertext pages
- [ ] W1.1.3 Implement: refactor `AESCryptor::write` into split operations (`write_iv` / `write_data`) or restructure do_flush loop into two loops; preserve per-page IV generation logic unchanged
- [ ] W1.1.4 Handle multi-mapping case: barrier must cover ALL dirty pages across mappings of the same file in the round — coordinate at EncryptedFile level (m_file.mutex already held in flush paths — verify)
- [ ] W1.1.5 Verify no write-path regression for read barrier paths (read_barrier/write_barrier semantics untouched)
- [ ] W1.1.6 Unit test: encrypted roundtrip + forced recovery scenarios pass
- [ ] W1.1.7 Fault-injection validation: W0.3.3 injection between IV/data writes now proves correct recovery in ALL reorder cases (before fix: demonstrate failure reproduction first — document!)
- [ ] W1.1.8 Measure cost: encrypted small-commit latency delta vs baseline — expect ≤ +1 barrier per commit; if regression >10%, evaluate batch-amortization refinement before proceeding
- [ ] W1.1.9 Patch documented in PATCHES/0001-encryption-iv-ordering.md with evidence chain

## W1.2 — OPT-4: Encrypted fsync deduplication

- [ ] W1.2.1 Map exact current behavior: `WriteWindowMgr::sync_all_mappings` → per-window `MapWindow::sync` → `EncryptedFileMapping::sync` → `do_sync` → `fsync(fd)` per window, same fd
- [ ] W1.2.2 Design: two-phase in WriteWindowMgr — phase 1: flush all windows (writes happen here); phase 2: single fsync per unique fd/file; then barrier as before. EncryptedFile identity keyed dedup (file path or fd identity)
- [ ] W1.2.3 Implement restructure in group_writer.cpp/file_mapper.cpp + encrypted_file_mapping.cpp split of sync() into flush() + shared-fsync participation
- [ ] W1.2.4 Verify ordering semantics unchanged: all ciphertext+IV writes still complete before barrier 1 (they happen in flush phase regardless)
- [ ] W1.2.5 Measure: syscall count per encrypted commit (strace/bpftrace Linux, signposts macOS) — target −50% at 3+ windows; latency improvement documented
- [ ] W1.2.6 Crash matrix re-run green
- [ ] W1.2.7 Patch documented in PATCHES/

## W1.3 — W1 validation gate

- [ ] W1.3.1 Full encrypted benchmark suite: latency non-inferior-or-better on all tested platforms
- [ ] W1.3.2 Crash matrix: encrypted variants green on macOS + Linux minimum; fault-injection IV-reorder case provably fixed
- [ ] W1.3.3 Zero file-format change confirmed: old files open, IV/HMAC layout untouched, no migration
- [ ] W1.3.4 Review by second pair of eyes on flush restructure (correctness-critical path)
- [ ] W1.3.5 Tag fork: `v14.14.0-rl1` (release candidate 1 of fork)

═══════════════════════════════════════════════════════════════════════════════
W2 — MINIMAL CORRECT SYNC PROTOCOL (contract-preserving, flag-guarded)
═══════════════════════════════════════════════════════════════════════════════

## W2.0 — Shared scaffolding

- [ ] W2.0.1 Implement runtime flag `REALM_SYNC_PROTOCOL` (env var + compile-time default v1) read in DB/alloc init; v1 = legacy exact behavior, v2 = minimal protocol
- [ ] W2.0.2 Document ordering-point contract in code comments at GroupCommitter::commit: point X (data+top_ref before selector) / point Y (selector before ack) — untouchable invariants
- [ ] W2.0.3 Write the protocol-equivalence proof note in PATCHES referencing research artifacts (coverage-subsumption evidence per platform)

## W2.1 — macOS/iOS path (Apple)

- [ ] W2.1.1 Implement v2-apple: skip per-window msync(MS_SYNC) in sync_all_mappings when v2 (evidence: barrier self-writeout, residual fsync 0µs — artifact 07 H2)
- [ ] W2.1.2 Optional pipelining kick: for dirty sets > threshold (start: 4MB), issue msync(MS_ASYNC) per window BEFORE barrier 1 — implement behind sub-flag, measure whether it helps or hurts; drop if neutral
- [ ] W2.1.3 GroupCommitter header path: remove msync of header window in v2 (barrier covers); keep flush() calls (needed for encrypted write path!)
- [ ] W2.1.4 IMPORTANT: verify flush() vs sync() separation — flush (encryption writeout) is essential and must stay regardless of sync elimination
- [ ] W2.1.5 Measure on macOS host: expect small-commit ≈ 256µs → ~57µs class (artifact baseline); document actual
- [ ] W2.1.6 Measure on physical iOS device(s): at least one recent (A15+) + note F_BARRIERFSYNC behavior variance; low-storage and memory-pressure scenarios
- [ ] W2.1.7 Edge audit: exFAT/external storage path (F_BARRIERFSYNC→F_FULLFSYNC promotion) — document behavior, no code change needed, but add to user-facing docs
- [ ] W2.1.8 Crash matrix green on macOS (v2 flag ON)

## W2.2 — Linux/Android path (POSIX)

- [ ] W2.2.1 Implement v2-linux: replace per-window msync(MS_SYNC) with `sync_file_range(fd, off, len, SYNC_FILE_RANGE_WRITE)` pipelining kick per window (non-blocking, no journal trigger — proof: fs/sync.c WB_SYNC_NONE path)
- [ ] W2.2.2 Ordering point X becomes single file-wide fdatasync/fsync in barrier(); verify File::barrier() on Linux = fsync (it is: file.cpp fallback) — evaluate switching both barriers to fdatasync where metadata persistence unneeded (OPT-7 — separate checkbox W2.2.6)
- [ ] W2.2.3 Selector flip + point Y: second file-wide sync — unchanged semantics
- [ ] W2.2.4 Encrypted interaction: flush phase unchanged (pwrites); dedup from W1.2 composes — verify combined behavior
- [ ] W2.2.5 Measure on Linux x86_64: syscall count per commit (expect N+2 → ~2-3 flush-issuing ops), latency, throughput; ext4 AND F2FS if available (F2FS in VM or skip-documented)
- [ ] W2.2.6 OPT-7: evaluate fdatasync-for-barrier on POSIX (mtime persistence irrelevant); implement if measurable win; document POSIX semantic reasoning
- [ ] W2.2.7 Measure on Android physical device: at least one mid/low-end (eMMC or UFS variance note) — Perfetto trace confirming flush count reduction
- [ ] W2.2.8 Crash matrix green on Linux (v2 ON)

## W2.3 — Windows path

- [ ] W2.3.1 Implement v2-windows: merge adjacent FlushViewOfFile ranges across windows before flushing (dirty-range coalescing); single FlushFileBuffers per ordering point (already file-scoped — verify current code doesn't multiply-call it per window: audit file_mapper.cpp msync Windows branch)
- [ ] W2.3.2 Measure with ETW: flush IRP counts per commit before/after
- [ ] W2.3.3 Latency benchmark on NTFS; note ReFS/exFAT divergence if testable
- [ ] W2.3.4 Crash matrix (process-kill level minimum) green

## W2.4 — W2 validation gate

- [ ] W2.4.1 Cross-platform crash-injection matrix green with v2 ON: macOS, Linux, Windows minimum; iOS/Android process-kill level on devices
- [ ] W2.4.2 Syscall-count reduction verified by tracing on each platform (strace/bpftrace/signposts/ETW evidence attached to PATCHES docs)
- [ ] W2.4.3 Performance: ≥3× small-commit latency improvement on ≥3 platforms vs baseline-v1; no regression >5% on large transactions
- [ ] W2.4.4 Protocol-semantics review: independent review that ordering points X/Y untouched, flush paths intact, flag fallback works (v1 runtime toggle verified)
- [ ] W2.4.5 Encrypted + v2 combined matrix green (W1 patches interact here — this is the interaction checkpoint)
- [ ] W2.4.6 Tag fork: `v14.14.0-rl2`

═══════════════════════════════════════════════════════════════════════════════
W3 — writeAsync: STRICT-COMPATIBLE GROUPED DURABILITY (parallel-capable)
═══════════════════════════════════════════════════════════════════════════════

## W3.1 — Core machinery audit (no core changes anticipated)

- [ ] W3.1.1 Verify and document callback-durability ordering chain: complete_async_commit → cb → run_async_completions → user callback (evidence already in artifact — re-confirm on pinned revision in fork)
- [ ] W3.1.2 Edge audit: close during pending sync — prepare_for_close state machine (Idle/Requesting/HasLock/HasCommits/Syncing) — write test per state
- [ ] W3.1.3 Edge audit: sync failure path — m_async_commit_has_failed → exception delivery to pending callbacks + subsequent behavior
- [ ] W3.1.4 Edge audit: multiple Realm instances same file (coordinator write-mutex handoff); interleaving sync writes with async queue
- [ ] W3.1.5 Edge audit: sync-session interaction (is_synchronizing pause in run_writes) if synced realms in scope; document behavior or exclude scope
- [ ] W3.1.6 Document batching semantics precisely: up to 20 commits/sync round (run_limit in run_writes), allow_grouping barrier requests, notify_only flows

## W3.2 — Binding exposure

- [ ] W3.2.1 Add to js_opt_in_spec.yml Realm methods: `async_begin_transaction`, `async_commit_transaction`, `async_cancel_transaction` — check exact object-store signatures (completion callback marshalling needs care: std::function + exception_ptr)
- [ ] W3.2.2 Regenerate bindings (bindgen jsi.ts/node.ts templates); handle AsyncHandle type mapping; verify callback threading model (completion fires on scheduler thread — verify which!)
- [ ] W3.2.3 Implement TS API in Realm.ts: `writeAsync<T>(callback: () => T, opts?): Promise<T>` — promise resolves post-durability, rejects with commit exception; validate not-in-transaction misuse
- [ ] W3.2.4 Implement `commitTransactionAsync` + `beginTransaction` pairing for manual flows; document mutual exclusion with sync commit paths
- [ ] W3.2.5 Cancellation surface: handle-based cancel where core supports; document semantics
- [ ] W3.2.6 React Native scheduler integration: verify react_scheduler drives completion delivery on JS thread correctly; test in RN example app (packages/realm-react or examples/)
- [ ] W3.2.7 Node scheduler integration: verify libuv-driven delivery; test in Node
- [ ] W3.2.8 TypeScript types + docs: resolution=durability-acknowledgement semantics; visibility-before-durability caveat for other readers; batching window explanation; when NOT to use (single large transactions gain nothing)

## W3.3 — App-facing batching ergonomics

- [ ] W3.3.1 Implement/document write-coalescing pattern guide (batch multiple mutations per writeAsync)
- [ ] W3.3.2 Optional helper: `realm.batchWrites(fns[])` or queue-draining utility — decide implement vs document-only
- [ ] W3.3.3 Migration guide section: which workloads should move to writeAsync (high-frequency small writes) vs stay sync (rare large transactions)

## W3.4 — W3 validation gate

- [ ] W3.4.1 Correctness test suite: completion ordering, error propagation, cancel paths, close-during-flight each state, interleaving with sync writes, multi-instance
- [ ] W3.4.2 Durability test: kill process after promise resolution → committed data present; kill before resolution → absence acceptable but no corruption (crash harness integration)
- [ ] W3.4.3 Performance: small-commit stream throughput ≈10-20× vs baseline; event-loop lag elimination measured in RN scenario
- [ ] W3.4.4 Example app demonstrating correct usage merged in examples/
- [ ] W3.4.5 Tag fork: `v14.14.0-rl3`

═══════════════════════════════════════════════════════════════════════════════
W4 — SECONDARY OPTIMIZATIONS (measurement-gated, strictly evidence-driven)
═══════════════════════════════════════════════════════════════════════════════

## W4.1 — OPT-6: preallocation on Linux/Android

- [ ] W4.1.1 Confirm hypothesis first: benchmark file-extension-heavy commit stream on ext4 measuring journal cost per extension (trace: journal commit counts)
- [ ] W4.1.2 Implement geometric-chunk fallocate at extension (alloc_slab/db layer — find exact extension point: SlabAlloc::attach_file/resize paths)
- [ ] W4.1.3 Measure: latency improvement + fragmentation effect; validate file size semantics don't confuse compaction logic or users (preallocated ≠ logical size — check all size consumers)
- [ ] W4.1.4 Platform gating: enable only where proven (ext4 Android/Linux); APFS/NTFS decision after measurement
- [ ] W4.1.5 Crash matrix still green (preallocation interacts with header file-size semantics — validate carefully)

## W4.2 — OPT-5: dirty-granularity tracking (ONLY if W2 leaves measured residue)

- [ ] W4.2.1 Post-W2 measurement review: is writeout work still materially excessive? If no → close as unnecessary, document decision
- [ ] W4.2.2 If proceeding: design dirty subrange tracking hooked into existing encryption write-barrier interception points
- [ ] W4.2.3 Implement + measure on mobile window sizes (1MB windows — the case that matters)
- [ ] W4.2.4 Validate crash matrix green

## W4.3 — Durability watermark (observability feature)

- [ ] W4.3.0 Design (depends on W3 completion): expose latest-durable-version query (uses existing version tracking in SharedInfo/version manager)
- [ ] W4.3.1 Implement core accessor + binding + TS API `realm.latestDurableVersion` (naming TBD in review)
- [ ] W4.3.2 Document operational use: post-crash reconciliation diagnostics, app checkpointing logic
- [ ] W4.3.3 Tests: watermark monotonicity, correctness under batching, strict-mode trivial correctness

═══════════════════════════════════════════════════════════════════════════════
ROLLOUT + RELEASE
═══════════════════════════════════════════════════════════════════════════════

## R1 — Integration release preparation

- [ ] R1.1 All PATCHES/ docs complete: per-patch rationale, evidence chain, validation results, rollback instructions
- [ ] R1.2 Realm-js changelog entries (project conventions: CHANGELOG.md format)
- [ ] R1.3 API documentation: writeAsync + durability semantics page; configuration reference updates
- [ ] R1.4 Feature-flag documentation: REALM_SYNC_PROTOCOL values, default, deprecation path for v1
- [ ] R1.5 Migration/upgrade guide: behavioral notes (none expected for sync path — verify and state explicitly)

## R2 — Staged rollout

- [ ] R2.1 Internal dogfood: one non-critical production surface first, v2 protocol OFF (W1 fixes only — correctness-only release)
- [ ] R2.2 Enable v2 protocol in dogfood with monitoring: crash reports, latency percentiles, ANR rate (Android), watchdog (iOS)
- [ ] R2.3 writeAsync opt-in adoption in selected high-frequency write paths; measure production event-loop lag improvement
- [ ] R2.4 Gradual rollout with kill-switch (remote flag or build flag per platform)
- [ ] R2.5 Production metrics review checklist: commit latency p50/p99, crash-free rate, corruption reports (must be zero), battery/energy observations where measurable

## R3 — Upstream/community consideration (optional but recommended)

- [ ] R3.1 Evaluate upstreaming FIX-1 to realm-core (MongoDB archived realm-js but core fixes may still matter to community forks e.g. realm community maintenance)
- [ ] R3.2 Publish benchmark methodology + results for community validation

═══════════════════════════════════════════════════════════════════════════════
EXPLICIT NON-GOALS (do not schedule — guard against scope creep)
═══════════════════════════════════════════════════════════════════════════════

- [ ] (NOT-TO-DO) No durability relaxation tiers — strict mandatory per constraints
- [ ] (NOT-TO-DO) No append-only commit-record format change (OPT-9) — gated behind W1-W4 measurement review only
- [ ] (NOT-TO-DO) No WAL addition / custom page cache / io_uring rewrite
- [ ] (NOT-TO-DO) No removal of ordering barriers or flush() calls — only proven coverage-redundant sync operations
- [ ] (NOT-TO-DO) No premature dirty-granularity work before W2 measurement review

═══════════════════════════════════════════════════════════════════════════════
DECISION LOG (fill as execution proceeds)
═══════════════════════════════════════════════════════════════════════════════

- [ ] D1: fork org/location decision — pending user input
- [ ] D2: execution start order: W0.2 baseline-first vs parallel W0.1+W1.1 — pending user input
- [ ] D3: msync(MS_ASYNC) pipelining on Apple: implement-vs-drop — pending measurement in W2.1.2
- [ ] D4: fdatasync-for-barrier on POSIX: pending measurement in W2.2.6
- [ ] D5: batchWrites helper API shape: implement-vs-document-only — pending W3.3.2 review
- [ ] D6: OPT-5 dirty-granularity go/no-go — pending W2 measurement review (W4.2.1)
