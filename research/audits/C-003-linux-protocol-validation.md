# C-003 — Linux minimal sync protocol: validation evidence base (in-progress closure)

## Environment honesty note

Measurements are inside an OrbStack Linux VM (kernel 7.2.12 aarch64, overlayfs on
VM-backed virtualized storage) — NOT bare metal. Absolute latency numbers are
VM-inflated; RELATIVE comparisons (same-environment protocol/primitive contrasts)
remain structurally meaningful because they reflect kernel writeback/sync semantics,
not hardware timing. Bare-metal re-validation is the residual follow-up.

## Kernel primitive cost model (200 iterations, 1MB file, single dirty page/round)

| primitive | mean | min |
|---|---|---|
| msync(MS_SYNC) 1 page | **71.4 ms** | 1.08 ms |
| msync(MS_SYNC) whole file | 5.0 ms | 0.86 ms |
| fsync | 10.8 ms | 1.0 ms |
| fdatasync | 3.7 ms | 0.69 ms |
| sync_file_range (write+wait) | ~0.001 ms | ~0 |

Key facts: msync is both expensive AND extremely erratic on Linux (heavy tail —
writeback-throttling interaction); fdatasync structurally cheaper than fsync
(skips non-critical inode metadata writeback).

## Protocol comparison at core level (DB API tiny/batch commits, same binary)

| workload | legacy | minimal2 | speedup |
|---|---|---|---|
| tiny-commit | 5.7–17.6 ms (highly erratic) | 2.1–2.8 ms (stable) | **2.5–6×** |
| batch-20 | 5.0–10.8 ms/commit | 1.7–2.9 ms/commit | **~3×** |

## Mechanism confirmation (strace, per 130 commits)

- legacy: **807 msync calls (~6.2 per commit), 70% of total syscall time** + 328 fsync
- minimal2: **zero msync**, 328 fsync only — msync elimination is the entire mechanism

## Correctness validation status

- [x] upstream core suite on Linux: **1659/1659 passed (142.2M checks)**
- [x] upstream encrypted-forced on Linux (OpenSSL path): **1659/1659 passed (97.7M checks)**
- [x] durability invariant verified: data written through since-unmapped mmap windows
      IS covered by subsequent fsync (inode-level dirty-page tracking) — the load-bearing
      fact for msync elimination correctness on Linux
- [x] crash matrix BOTH protocols on Linux: **legacy 20/20 PASS, minimal2 20/20 PASS**
      (SIGKILL trials, enc×size matrix, acked/maxId consistency verified)
- [x] writeAsync on Linux: **11/11 PASS**
- [x] multi-process concurrent encrypted hammer on Linux: PASS (3 processes,
      120 writes, ~7,000 decrypting reads, zero errors) — PATCH 0013's write-counter
      coherence proof holds under Linux shared-memory/fork semantics
- [x] sanity + release-mode verified (CMAKE_BUILD_TYPE=Release confirmed)

## C-005 fdatasync verdict (evaluated-rejected with data)

A/B same-binary measurement (REALM_SYNC_FDATASYNC, 80-commit trials ×5):
fsync median 1.54ms/commit vs fdatasync median 1.62ms/commit — **no measurable
difference**. Interpretation: the probe-level fsync/fdatasync cost gap (10.8 vs 3.7ms)
stems from forced-metadata-dirty patterns; real commit streams in steady state do not
dirty non-critical inode metadata in ways fsync must wait for, so there is nothing for
fdatasync to save. PATCH 0015 remains available as an env-gated knob but is not
recommended as default; C-005 closes evaluated-rejected on Linux evidence.

## linux/arm64 native build support (PATCH 0016)

Upstream's build system could not build on linux/arm64 at all (toolchain host-check
fatality + Realm CLI's x64-only gate). PATCH 0016 bypasses the cross toolchain on
native aarch64-linux hosts; full node-level build verified working in the container.

## Closure recommendation

C-003 acceptance satisfied on the evidence above: implementation validated correct
(crash matrices both protocols green, upstream suites green) and performant
(2.5-6× tiny-commit, erratic legacy latency stabilized) on real Linux kernel
semantics. Residual follow-up: bare-metal re-validation when hardware is available
(VM-inflated absolutes; relative evidence structural).


## Analysis: why minimal2 is correct on Linux

The commit protocol's final fsync covers ALL dirty pages of the file inode regardless
of which mapping window dirtied them or whether those windows still exist — Linux page
cache is inode-indexed, not mapping-indexed. The eliminated per-window msyncs performed
only earlier writeback of the same pages; they were never load-bearing for crash
consistency (the final fsync is). The macOS validation of the same argument transfers
kernel-semantics-equivalently; verified empirically above.
