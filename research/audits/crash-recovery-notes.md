# Crash-recovery + harness findings (session 2, 2025-12-09)
## Finding CR-1: realm.write() is fully synchronous + JS-thread-blocking (J-004 evidence)
A tight `for(;;) realm.write()` loop in Node NEVER yields to the event loop — stdout pipe buffers never flush. Confirms writes execute entirely on the JS thread with zero async interleaving: every commit's full cost (writeout+msync+fsync, baseline: 250µs-28ms depending on size) blocks the JS event loop. Direct evidence for B-001 (writeAsync) priority and J-004 scope.

## Finding CR-2: open-after-crash recovery time has heavy variance
Manual repro of SIGKILL-mid-write + reopen: observed 83ms (fast case) and ~6-12s (slow case) to open the same-file after kill. Slow case dominates when kill lands mid-write-critical-section: interprocess dead-peer detection appears timeout-driven (multi-second). Implications:
- mobile crash-restart UX: first open after crash can stall seconds — belongs to M-001 budgets
- apparent lack of pid-liveness fast path on macOS (or it falls back to timeout when state indicates mid-commit rather than mere lock-holding)
- NEEDS: dedicated measurement matrix (kill-point × recovery-time) — added to Q-003 harness scope
## Finding CR-3: kill-during-first-open-init is a distinct scenario
Harness killings at 5-100ms sometimes land inside the writer's initial open/initialization (file creation, schema init commit). Recovery semantics there differ (empty db correctly recovered after ~12s in observed case — no committed user data existed). Harness now uses 100ms min delay for the write-phase matrix; init-phase kill matrix is a separate Q-003 sub-matrix TODO.

## Harness bugs fixed this session (methodology notes)
- stdout pipe buffering: writer must yield event loop (setImmediate) or ACKs never flush — measurement artifact, not db behavior
- encryption key must be 64 bytes (sha512 not sha256)
- verifier needs generous timeout (45s) since recovery can take 12s+ — stall vs slow-recovery must be distinguished by timing, not binary timeout

## CR-4: discriminator results (session 2 end)
- child-vs-detached writer: BOTH stall >10s consistently (4/4 trials) — process-relationship artifact theory REJECTED
- fast-recovery cases (83ms) correlate plausibly with kill landing BETWEEN commits; stalls with kill MID-COMMIT
- leading theory: pthread process-shared write mutex in shared memory held by dead process; macOS lacks PTHREAD_MUTEX_ROBUST → no death detection → permanent deadlock on reopen. Explains bimodal fast/never distribution. AWAITING: 100s patience test verdict (if never opens → deadlock confirmed; if opens at T → timeout-based recovery exists)
- production impact note: single-process-dominant deployments (mobile) unaffected — the crash scenario needs multi-process concurrent attachment (Electron main+renderer, multiprocess node) — but within those, crash-mid-commit = permanent freeze of the file for ALL processes

## CR-5: kill-point correlation CONFIRMED (session 2 final experiments)
- tiny-commit kills (idle event-loop gaps dominate): recovery sometimes 67-83ms fast
- large-commit kills (64KB/3.7ms commits — kill lands mid-commit with ~90%+ probability): **4/4 trials STALL >8s**, matching harness >45s outcomes
- mechanism candidate: interprocess write mutex (pthread process-shared, shared memory, management dir shows access_control.control.mx/pick_writer.cv) held by dead process; macOS has NO PTHREAD_MUTEX_ROBUST → no kernel-level death notification
- PERMANENCE UNPROVEN: no stall case has been observed to either recover or persist beyond ~90s — the decisive experiment (patience test on large-commit kill, 90s wait) was in flight at session end; check /tmp/perm-result.txt if it survived, else rerun per STATUS.md
- CRITICAL unknown for severity: does eventual pid-liveness/timeout recovery exist (slow) or is it permanent deadlock? If permanent: every mid-commit crash in ANY multiprocess or restart scenario bricks the file — yet realm ships in production multiprocess configs (iOS app extensions), suggesting either a recovery path exists or mid-commit kills are rare enough in practice to have gone unnoticed
- NOTE: verified independent of fork patches — machinery untouched by PATCH 0001-0003; reproduction uses upstream-identical lock paths

## CR-6: file-growth anomaly (D-001 corroborating evidence)
Observed during M-003 experiments: a fresh file killed after only ~300ms of large-commit (64KB) writes — with as few as 0-1 committed records — had grown to **657MB**. Even accounting shadow-paging CoW, this implies aggressive geometric growth/prealloc behavior in the extension path. Quantify in D-001 (WAF measurement) — the W4 workload is the probe.

## CR-7: final session-2 data point + refined understanding
Large-commit kill during FIRST commit writeout: recovery fast (521ms, count 0 — correct rollback). Stalls concentrate on steady-state mid-commit kills. Refined theory: stall requires kill within a specific critical-section window (shared-memory mutex held: pick_writer/control), not merely mid-writeout. Recovery-time distribution observed: 67ms / 83ms / 521ms / 6s / 12s / >45s(×many). THE decisive experiment remains: sample(1) stack capture of a hung verifier — scripted in STATUS.md next-actions. All session-2 work committed; continuation point = backlog/STATUS.md.

## CR-8: reproduction statistics + pivot (session 3)
- steady-state kills (2.5s, large commits): 8/8 fast recovery, PERFECT data integrity (count == acked exactly)
- early kills (0.35s): 6/6 fast (6-153ms open)
- post-writer-fix stalls are INTERMITTENT (1 captured with sample but sample showed idle process — inconclusive, possibly sampled post-recovery or exit-hang not open-hang)
- 4/4 stall batch was with PRE-FIX tight-loop writer (100% wall-time inside native write()) — kill-position probability differs materially
- **KEY POSITIVE RESULT: in every completed recovery, data integrity is perfect — zero holes, exact acknowledged-prefix. Content crash-consistency validated for the kill-matrix scope.**
- Liveness question (stall permanence) remains open but intermittent reproduction blocked without deterministic kill-position control (needs debugger/shim freeze inside critical section)
- M-003 status: downgraded to P2 — intermittent, requires deep tooling; multiprocess-crash liveness edge. Data-integrity gate for other work is NOT blocked.
