# K-003 — thread-priority/QoS audit: commit and notify threads

## Verdict: audit complete — no tuning justified (inversion not demonstrated); macOS leg closed

## Findings (source audit, macOS path)

1. **AsyncCommitHelper thread** (`db.cpp:1992`): plain `std::thread` — default
   priority, no QoS class, no scheduling parameters. This thread executes the
   durability round on the `writeAsync` latency path.
2. **No priority/QoS APIs anywhere**: zero hits for `sched_setscheduler`,
   `pthread_setschedparam`, `pthread_set_qos_class_self_np`, `setpriority`, `nice`
   across `util/thread*`, `db.cpp`, object-store — no thread in the commit/notify
   machinery carries any QoS hint.
3. **Logic-level prioritization exists** (`db.cpp:2163`): synchronous transaction
   requests are dequeued ahead of async ones — request-ordering priority, orthogonal
   to thread scheduling priority.
4. **External commit helper** (cross-process change notification): separate
   epoll/kqueue thread per OS — same default-priority pattern.
5. Notification delivery itself runs on the JS event loop in this fork — no
   dedicated core notify thread exists to audit.

## Inversion analysis

Priority inversion scenario: async commit helper competes at default priority with
compute-saturated UI/main workload → durability completion delayed → writeAsync
resolution latency inflated.

- **macOS desktop**: helper threads do short bursts (µs-ms scale) of mostly
  blocking I/O (fsync-class); the scheduler naturally boosts I/O-bound threads over
  compute-bound ones. Inversion requires sustained many-core compute saturation —
  not demonstrated in any workload profiled in this program (machine-load
  sensitivity in measurements was noise-level, not inversion-level).
- **Mobile**: the scenario is more plausible (fewer cores, aggressive UI priority)
  but verification requires on-device testing — platform-blocked, same as M-002.

## Decision

The item's acceptance is "audit + verdict; tuning IF inversion demonstrated".
Inversion is not demonstrated on any platform measurable here, and unconditional
QoS hints carry their own risk (mis-boosted helper threads can starve foreground
work). **No tuning implemented.** Recorded as the correct verdict per DoD.

Respawn condition: if M-002 device access ever materializes, test commit-latency
under sustained UI-thread saturation; implement `pthread_set_qos_class_self_np(QOS_CLASS_USER_INITIATED)` on the async commit helper if inversion appears.


## Linux leg addendum (2025-12-10)

Runtime inspection in the aarch64 Linux container (`/proc/self/task` while realm open):
all 9 threads — including realm-core's commit/durability helpers — run at uniform
`prio=20, nice=0` (SCHED_OTHER default). No priority differentiation anywhere in the
commit path on Linux, matching the macOS source-level finding. No tuning is justified:
no measured contention scenario exists in the validation matrix, and Linux CFS
proportional-share scheduling already prevents starvation. Verdict unchanged: audit
complete, no action. Device/mobile legs remain device-blocked.
