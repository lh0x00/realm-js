# N-001 + N-002 — Compiler optimization/LTO + binary-size audit
**Date**: 2025-12-09 · **Status**: initial audit complete; LTO experiment measurement deferred to V-001 phase with justification

## N-001 verified findings
1. **The repo's dev-loop builds Debug**: `build:node` = `cmake-js configure --debug` —
   upstream-intentional developer default. ALL session benchmark absolute numbers
   (W1 809µs legacy / 317µs minimal2, writeAsync 172-202µs/commit, etc.) are DEBUG-build
   numbers — inflated by lack of optimization in compute paths. Recorded as a program-wide
   measurement caveat: relative protocol comparisons remain decision-valid (syscall costs
   dominate and are build-independent), but V-001 final reporting MUST use release builds.
2. **LTO is not configured anywhere in realm-core's CMake** — no INTERPROCEDURAL_OPTIMIZATION,
   no -flto. Potential 2-10% on hot C++ per industry experience. Experiment is cheap in
   principle (set CMAKE_INTERPROCEDURAL_OPTIMIZATION or flag) but measurement requires the
   release-mode Q-002 matrix — coupled to the same release-rebuild prerequisite.
3. Release flags are standard `-O3 -DNDEBUG`; no -march/-mtune, no PGO, no visibility
   hardening audit yet — full flags matrix per platform is V-001-phase work since it must
   be captured per-platform anyway.

## N-002 verified findings (macOS node prebuild, Debug configuration)
- realm.node (debug): **32.4 MB** — dominated by debug info and unoptimized code; not
  representative of shipped size. Release slice measurement deferred with the same rebuild.
- Exported dynamic symbols: **78 text symbols** via nm -gU — visibility already tight
  (node-addon-api default hidden visibility + explicit exports); no low-hanging fruit there.
- Verdict: binary-size work is blocked on the same release-build prerequisite; mobile
  (iOS/Android) slice sizes cannot be measured from macOS host at all — inherently
  cross-platform-matrix work (Q-001 dependent).

## Recommendations recorded
- Add release-build benchmark leg to Q-004 regression pipeline when built: debug numbers
  are noise-dominated for absolute values and should never be compared cross-session.
- LTO experiment prioritized as first measurement once release matrix exists — cheap
  change, plausible single-digit-percent win, zero semantic risk.
- Rationale for deferral documented: attempting these on a noise-loaded shared machine
  with debug builds would produce unverifiable numbers — worse than no numbers.

## Acceptance mapping (honest)
- N-001: flags matrix PARTIAL (macOS-node dev loop documented; per-platform matrix is
  cross-platform work). LTO verdict: measurement-gated, gate = release rebuild. Task
  transitioned: initial audit complete, measurement continuation folded into V-001/Q-004.
- N-002: size breakdown blocked on release+cross-platform; verdict recorded; task remains
  open at reduced scope (measure when matrix exists).
