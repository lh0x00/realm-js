# VALIDATION FRAMEWORK — acceptance criteria, execution gates, coordination rules

## 1. Mandatory task execution lifecycle

Every task passes through these stages; skipping stages invalidates completion:

```
UNDERSTAND → INVESTIGATE → VERIFY-PROBLEM → DESIGN → IMPLEMENT → TEST →
BENCHMARK → REVIEW → REFINE → INTEGRATE → VERIFY
```

**Before implementation** (gate): [ ] problem confirmed to exist on pinned revision [ ] complete execution path understood and documented in task notes [ ] relevant baseline measurement exists [ ] correctness invariants identified explicitly [ ] alternatives reviewed with trade-offs [ ] dependencies verified complete.

**During implementation** (rules): preserve architectural boundaries · follow repo conventions (`.clang-format`, existing naming) · prefer existing mechanisms over new ones · no unrelated changes · regression protection included in the same change · small reviewable commits.

**After implementation** (gate): [ ] targeted tests pass [ ] integration tests pass [ ] correctness validation per §3 [ ] benchmark comparison vs baseline-v1 [ ] unexpected regressions investigated (not rationalized) [ ] implementation review completed [ ] refinements applied.

**Never mark complete because**: code compiles / tests pass locally once / "it worked on my machine" / benchmarks improved while correctness validation pending.

## 2. Performance acceptance criteria (global standards)

Metrics collected per workload (all applicable): ops/sec · txn throughput · commit latency · query latency · p50/p95/p99/p99.9 · CPU-time/op · native+JS memory · allocation frequency · sync syscalls/txn · device flush requests/txn · bytes-written/txn · write amplification · page faults · lock hold-time · thread wakeups · context switches · event-loop lag · file growth.

**Rules**:
1. Improvement targets derive from measured baseline-v1 — no arbitrary percentages invented. Targets already in tasks (e.g. "≥3× small-commit on Apple") derive from measured protocol-cost decomposition [R07]: they represent removing measured waste, not aspirations.
2. Every optimization must show benefit on its target workload AND non-regression elsewhere: regression limits — p50 +5%, p99 +10% on any workload in suite unless explicitly justified and approved in review.
3. Tail latency matters: an optimization improving mean but degrading p99.9 requires explicit justification.
4. Microbenchmark-only evidence is insufficient for sync/storage claims — production-shaped workload (Q-005) confirmation required before final acceptance.
5. Cross-device comparisons invalid: same hardware/OS/filesystem or it doesn't count.

## 3. Correctness acceptance criteria (global invariants)

Any task touching storage/sync/transactions/concurrency/encryption/persistence must verify applicable invariants:

| Invariant | Validation method |
|---|---|
| Atomic commit publication (version N or N−1, never partial) | Q-003 crash matrix |
| Ordering point X: data+top_ref durable before selector flip | code review + injection testing |
| Ordering point Y: selector durable before acknowledgment | code review + kill-after-ack test |
| Reader consistency/isolation (readers never see torn versions) | concurrent-reader stress tests |
| Encryption integrity (every reachable page HMAC-valid post-recovery) | HMAC verification in recovery validator |
| Error propagation (sync failures surface, never silent) | P-002 fault-injection suite |
| Thread safety | TSAN runs where available + stress |
| Interprocess safety | multi-process concurrent tests |
| Backward compatibility (pre-fork files open; no format change unless explicitly sanctioned) | compat test fixtures |
| API compatibility (additive-only, no behavioral regression of existing API) | existing integration-test suites |

**Non-negotiable rules**:
1. Never approve synchronization removal on benchmark evidence alone — coverage-subsumption proof (kernel-semantics argument or measurement like residual-fsync-0µs) + crash matrix required.
2. Never silently weaken durability — strict durability is a user constraint. Any perceived need to relax must be escalated, not implemented.
3. Async-commit acknowledgment must remain post-durability (promise-resolution ordering is correctness).

## 4. Benchmark & instrumentation plan (summary — details in Q-002 task)

| Component | Content |
|---|---|
| Harness | `packages/realm/benchmarks/` or integration-tests extension; JSON artifacts; environment metadata embedded |
| Workloads | 7 core (single-commit, small-stream, large-txn, bursty, sustained, concurrent-readers, mixed) × encrypted/plain; + Q-005 realistic scenarios (message-list, write-ingestion, browse, churn) |
| Tracing recipes | macOS: xctrace File Activity + os_signpost · Linux: bpftrace vfs_fsync_range/blkdev_issue_flush + strace · Android: Perfetto + simpleperf · Windows: WPR/WPA ETW |
| Instrumentation | O-001 compile-time-zero-cost hooks at commit-phase boundaries |
| Regression pipeline | Q-004: automated comparison vs baseline-v1; thresholds p50+5%/p99+10%; seeded-regression proven |
| Baseline governance | baseline-v1 immutable; new baselines only via explicit re-baseline event with justification recorded |

## 5. Cross-platform validation matrix

Every implementation task validated per this matrix (✓ = required, ○ = best-effort, — = n/a):

| Platform | Build | Unit/integration tests | Benchmarks | Crash matrix | Device-flush tracing |
|---|---|---|---|---|---|
| macOS arm64 (host) | ✓ | ✓ | ✓ | ✓ | ✓ signposts |
| iOS device (recent) | ✓ | ✓ | ✓ | ○ process-kill level | ○ signposts |
| Android arm64 device | ✓ | ✓ | ✓ | ○ process-kill level | ✓ perfetto (rooted dev builds) |
| Linux x86_64 | ✓ | ✓ | ✓ | ✓ | ✓ bpftrace |
| Windows x64 | ✓ | ✓ | ✓ | ○ process-kill level | ✓ ETW |

Filesystem coverage: APFS primary; ext4 required for C-003; F2FS/XFS/Btrfs/NTFS via F-002 best-effort matrix. ReFS/exFAT documented-not-tested acceptable.

## 6. Regression protection checklist (per change)

[ ] existing unit tests unaffected (all pass)
[ ] new behavior covered by new tests in same commit
[ ] benchmark suite shows no unexplained regression beyond limits
[ ] crash matrix green if sync/storage/encryption touched
[ ] encrypted+unencrypted parity verified where applicable
[ ] flag fallback (v1) trace-identical for protocol changes
[ ] TSAN/stress where concurrency touched
[ ] binary-size impact noted for mobile-relevant changes
[ ] PATCHES/ doc updated with evidence chain

## 7. Agent coordination rules

**Ownership model**: workstreams own components per DEPENDENCIES.md §2 conflict matrix. Ownership is per-phase, handed off explicitly in backlog notes.

**Agent mandatory reports** (on task completion or blocking):
- work completed + source changes (files/functions)
- verified findings (with evidence links)
- benchmark results (artifact paths)
- correctness validation performed
- remaining risks
- blockers (exact blocker + resume condition)
- newly discovered issues → added to BACKLOG.md with new IDs, never kept in private lists
- dependency changes discovered

**Rules**:
1. Inspect existing implementation before writing anything new; reuse shared infrastructure.
2. No competing implementations of the same mechanism — check conflict matrix first.
3. Read-only investigation tasks never land behavioral changes.
4. Two reviewers for correctness-critical paths (G-001, C-002/003/004/006, B-001 durability semantics).
5. Scope creep is escalated, not absorbed: new work becomes new tasks.

## 8. Completion rules

A task is **Completed** only when ALL hold:
[ ] original problem verified real on pinned revision
[ ] objective satisfied per acceptance criteria
[ ] code changes complete and reviewed
[ ] tests complete (targeted + regression)
[ ] correctness invariants verified per §3
[ ] performance results recorded (where applicable)
[ ] compatibility verified per §3
[ ] no unresolved unacceptable regressions
[ ] documentation updated (PATCHES/, API docs, migration notes as applicable)
[ ] validation checklist in task fully checked

**Research/investigation tasks** complete successfully with verdicts: `Confirmed → spawned tasks` / `Rejected: unnecessary|unsafe|ineffective|unjustified` — rejection with evidence is a successful outcome, never a failure.

**Blocked tasks** must carry: exact blocker description + concrete resume condition + escalation path.

**Verified vs Completed**: Verified = validation passed pre-integration; Completed = integrated + full DoD.

## 9. Final completion checklist (initiative level — V-001 references this)

[ ] all P0 tasks Completed
[ ] all P1 tasks Completed or explicitly Rejected-with-evidence
[ ] P2/P3 dispositioned (completed/rejected/deferred-with-reason)
[ ] zero known correctness defects in strict-durability path
[ ] final-vs-baseline report published across all workloads + platforms
[ ] crash matrix green on final integrated state across matrix platforms
[ ] regression pipeline operational as permanent infrastructure
[ ] PATCHES/ documentation complete per patch
[ ] user-facing documentation: writeAsync API, durability semantics, flag references, migration notes
[ ] rollback validated per patch
[ ] risk register reviewed: no Critical/High risk unmitigated
