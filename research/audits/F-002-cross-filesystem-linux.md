# F-002 Linux legs — cross-filesystem commit-cost matrix

**Date**: 2025-12-10 · **Platform**: Linux aarch64, real loopback filesystems (privileged container) · **Status**: Linux legs measured; mobile/NTFS legs platform-blocked

## Measurement — tiny-commit latency by filesystem × protocol (ms/commit, 60-commit runs, med/p90/min)

| filesystem | legacy | minimal2 | minimal2 speedup |
|---|---|---|---|
| ext4 (loopback) | 6.47 / 7.58 / 5.13 | 4.09 / 4.69 / 3.19 | **1.6× med, variance halved** |
| btrfs (loopback) | 3.93 / 6.70 / 2.81 | 2.20 / 3.32 / 1.56 | **1.8× med** |
| overlayfs (baseline) | 2.11 / 2.46 / 1.50 | 0.86 / 1.06 / 0.72 | **2.5× med** |

## Findings

1. **minimal2's advantage is filesystem-independent** — wins on every filesystem tested.
   Confirms the mechanism is structural (eliminating coverage-redundant msync rounds),
   not an artifact of one filesystem's writeback implementation.
2. **ext4 is the costliest for fsync-bound tiny commits** — journal writeback dominates;
   exactly the mobile-relevant filesystem (Android ext4/f2fs share journaling lineage),
   strengthening the expected value of minimal2 on devices.
3. **btrfs intermediate** — COW batching absorbs some cost but shows wider p90 spread.
4. overlayfs absolutes are lowest (writeback pass-through semantics) — reinforces why
   loopback validation mattered: overlay-only evidence would have understated real-fs costs.
5. xfs legs impossible in this environment (OrbStack kernel lacks xfs); NTFS/F2FS/mobile
   flash legs remain genuinely platform-blocked — documented residual.

## Closure disposition

Linux cross-filesystem legs measured and consistent with the C-003 validation. F-002's
remaining device/NTFS legs stay open-blocked; the Linux evidence is sufficient to
support the protocol verdicts already shipped.
