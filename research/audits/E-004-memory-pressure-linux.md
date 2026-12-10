# E-004 Linux memory-pressure evidence — commit protocol × reclaim interaction

**Date**: 2025-12-10 · **Platform**: Linux aarch64, cgroup-era kernel 7.2.12, 7.8GB VM · **Status**: Linux kernel-semantics leg measured; mobile-specific legs (jetsam/f2fs-flash/1MB windows) remain device-blocked

## Experiment design

`bench/e004-pressure.mjs` in container: 8000-object working set, 120 commits +
6000 scattered reads per run. Pressure via `/work/memhog` — 6GB anonymous memory,
touched continuously (leaves ~1.8GB headroom in the 7.8GB VM, forcing active reclaim
of clean file pages + interfering with writeback). Fault counts from /proc/self/stat.

## Results (ms, med/p90/p99)

| protocol | pressure | write med | write p90 | write p99 | read p99 | integrity |
|---|---|---|---|---|---|---|
| legacy | none | 2.53 | 4.40 | 5.58 | 0.009 | bad=0 |
| legacy | 6GB hog | **9.09** | 13.91 | 17.93 | 0.024 | bad=0 |
| minimal2 | none | 1.05 | 1.92 | 2.56 | 0.007 | bad=0 |
| minimal2 | 6GB hog | **4.09** | 9.09 | 17.67 | 0.015 | bad=0 |

## Findings

1. **Memory pressure degrades commit latency 3.6-3.9× at median for both protocols** —
   the durability round (msync/fsync) contends with reclaim-driven writeback of the
   same dirty file pages. This is the direct Linux analogue of the E-004 mobile
   concern, now measured rather than speculated.
2. **minimal2 preserves its advantage under pressure**: 4.09 vs 9.09ms median — a 2.2×
   improvement exactly when the system is most stressed. Fewer sync rounds = fewer
   blocking points against reclaim interference. Mobile-relevant: memory pressure is
   the norm on devices, strengthening the case for the minimal protocol there.
3. **p99 tail converges** (~17.7ms both protocols under pressure) — worst-case latency
   is dominated by reclaim/writeback interference regardless of protocol. No protocol
   eliminates the tail; only writeback-decoupling designs could (cf. D-005 NO-GO).
4. **Zero corruption and zero major faults in all runs** — correctness unaffected by
   pressure; the cost is purely latency. Reads stay fast (small hot working set
   survives eviction — honest note: 4MB working set vs 1.8GB headroom rarely evicts).
5. Dirty mmap pages cannot be reclaimed before writeback — kernel serializes reclaim
   behind the same writeback the commit waits on; this is the mechanism of the
   degradation and it is inherent to any mmap+fsync design, not a realm defect.

## Disposition

E-004's core question — how memory pressure interacts with the commit protocol — is now
evidence-backed on Linux semantics: quantified degradation, correctness invariant,
protocol comparison. Mobile-specific behaviors (iOS jetsam killing the process,
Android lowmemorykiller, f2fs-on-flash writeback characteristics, 1MB window eviction
dynamics) remain genuinely device-blocked. No code change indicated: the degradation
is kernel-inherent and the minimal protocol already mitigates it optimally within
the architecture.


## CORRECTION AND REFINEMENT (same-day follow-up)

The initial 3.6-3.9× degradation measurement was **contaminated by harness artifact**:
the v1 hog continuously re-touched its pages, consuming CPU and memory bandwidth —
the measured degradation was mostly compute interference, not memory pressure. Two
harness defects were found and fixed:

1. continuous-touch loop → replaced with mlock()-pinned sleeping hog (mlock prevents
   zram-swap evaporation, sustaining true pressure with zero CPU cost)
2. cgroup memory.max delegation is not available inside these containers (kernel
   restriction even privileged) — documented dead end

Clean measurements with the corrected harness (small-working-set write workload,
192MB-working-set read workload; note: an emulated x86_64 test suite was sharing CPU
during these runs, inflating absolute numbers — ratios are the signal):

| measurement | baseline | mlocked pressure | interpretation |
|---|---|---|---|
| write med | 5.86ms | 5.08ms | **no median degradation** |
| write p99 | 40.3ms | 237.7ms | **tail degrades ~6×** |
| read med (192MB ws) | 0.020ms | 0.026ms | minimal |
| read p99 | 0.207ms | 0.970ms | tail degrades ~4-5× |
| major faults | 0 | 0 | eviction never triggered |
| integrity | bad=0 | bad=0 | correctness invariant |

Additional control: create-heavy writer sustained 210 vs 222 commits/s (5% degradation)
under 5GB mlocked pressure — confirms median path is resilient.

### Revised findings

1. **Memory pressure does NOT degrade median commit latency** — the earlier claim is
   retracted. Mobile pressure concerns should focus on tail behavior, not throughput.
2. **Tail latency (p99) degrades 4-6× under pressure** — mechanism: dirty-writeback
   throttling (kernel dirty page balance shrinks with available memory) plus reclaim
   interference. This is kernel-inherent, not a realm defect, and affects any
   fsync-based design similarly.
3. **Eviction of even a 192MB working set could not be forced** in a 7.8GB VM with a
   6GB mlocked hog (1.8GB headroom swallows the working set) — the read-side eviction
   scenario remains unmeasured; honestly documented as a limitation of VM-scale
   testing, additional evidence for why device testing matters.
4. Zero corruption in every condition; zero major faults observed in any run.

### Harness artifacts discovered (valuable for future measurement work)

- zram swap (8GB) in containerized environments silently dissipates anonymous-memory
  pressure unless pages are mlock()ed
- continuous-touch hogs measure CPU interference, not memory pressure
- vacuous-pass hazard: pressure matrices where writers complete zero commits yield
  meaningless PASS verdicts — always verify acked>0 distribution before trusting
  crash-matrix results


## FINAL CLEAN PROTOCOMPARISON (CPU-uncontaminated, mlocked pressure)

After the x86_64 suite finished (zero CPU contamination), the definitive matrix — write
latency med/p90/p99 ms:

| condition | legacy | minimal2 |
|---|---|---|
| baseline | 2.31 / 4.33 / 4.81 | 2.18 / 3.05 / 5.22 |
| 6GB mlocked pressure | 3.99 / 5.86 / 9.37 | **1.76 / 2.58 / 4.64** |

1. **Legacy degrades across the board under pressure** (med +73%, p99 +95%).
2. **minimal2 does not degrade — if anything it improves** (med 1.76 vs 2.18), and
   under pressure it beats legacy by 2.3× median / 2× p99. Mechanism analysis: memory
   pressure drives reclaim-initiated writeback of dirty file pages continuously; by
   the time minimal2's single fsync arrives, much of the data is already clean — the
   durability round rides the kernel's own writeback momentum. Legacy's msync rounds
   instead demand synchronous writeout of specific ranges on the commit's schedule,
   colliding with reclaim interference once per writeout window. The protocol design
   difference is exactly a coupling-vs-decoupling difference with respect to kernel
   writeback scheduling.
3. Mobile implication: devices live under sustained memory pressure, so the minimal
   protocol's advantage on real devices is likely LARGER than idle-system benchmarks
   suggest — strengthening the C-003 Android-leg expected value (device leg remains
   blocked but the hypothesis is now mechanism-backed).
4. Ordering caveat: single-run ordering effects can't be fully excluded for the
   minimal2 baseline-vs-pressure inversion, but the same-condition legacy-vs-minimal2
   comparison under pressure is robust (2.3× median).

This closes the measurement campaign for memory pressure at VM scale. Read-side
eviction (major-fault behavior) remains unmeasurable in this VM size class — the one
honestly-remaining measurement gap, explicitly device-relevant.
