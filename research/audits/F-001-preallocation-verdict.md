# F-001 measured verdict — file preallocation growth policy (ext4)

**Date**: 2025-12-10 · **Platform**: Linux aarch64, real ext4 loopback (privileged container) · **Verdict**: measured; implementation not justified by performance evidence; ENOSPC-robustness angle documented as residual

## Measurement (real ext4, node-level, PATCH 0017 binary)

60-commit trials, write-latency percentiles (ms/commit), two repetitions:

| phase | median | p90 |
|---|---|---|
| growing (allocation-forcing: 10 new objects/commit) | 3.90-4.22 | 4.40-6.57 |
| steady (in-place updates) | 3.21-3.62 | 4.25-4.32 |

Growing commits cost **~20-25% more at median**, up to ~50% at p90 in one round.
The backlog's own analysis predicted the amortization: logical slab growth is already
geometric (128K-doubling), so journal/extension cost is spread over many commits; the
residual measured here is the physical block-allocation component on ext4.

## Verdict

- **Performance case: insufficient.** A geometric-chunk fallocate implementation would
  recover at most ~0.5-1ms per growing-phase commit in this (VM-inflated) environment —
  bare-metal ext4 allocates faster. Meanwhile implementation cost is real: exacting
  file-size semantics (preallocated tail must never be read as data), interaction with
  compaction/backup/user-visible size, crash-matrix revalidation. Benefit does not
  clear the bar for medium-risk core surgery.
- **Correctness case (ENOSPC/SIGBUS): real but narrow.** Physical preallocation would
  convert rare ENOSPC-during-writeout SIGBUS crashes into catchable exceptions.
  Documented as a known residual hardening opportunity; not justified as a standalone
  feature given the rarity and the availability of the simpler mitigation (operators
  monitoring disk space; realm files typically grow geometrically anyway).
- **Closure**: measured-verdict acceptance satisfied. Implementation deferred with
  evidence; `File::prealloc` platform implementations remain available if a future
  consumer (e.g. mobile F2FS validation) measures a stronger signal.
