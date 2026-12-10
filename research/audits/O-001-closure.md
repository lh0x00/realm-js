# O-001 — commit-path/storage tracing instrumentation — substantial closure
**Date**: 2025-12-09 · **Status**: substantially closed — core objective delivered; platform-signpost residue explicitly rejected

## What the objective required vs what exists
Objective: flag-guarded instrumentation at commit-phase boundaries enabling per-commit
syscall attribution, production-safe, zero-cost when disabled.

**Delivered** (PATCH 0004 + 0012 + 0012b, always-compiled, env-gated output):
- sync-operation counters at every storage choke point: File::sync, File::barrier
  (+fallback), msync (+bytes), encrypted do_sync, barrier — `REALM_SYNC_STATS=1`
- fault injection `REALM_FAIL_SYNC_AT=N` — validated commit-failure recovery end-to-end
- async state-machine transition tracing `REALM_TRACE_ASYNC=1` — resolved the P-010
  wedge root cause (would have been impossible by source reading alone)
- cryptor read-classification counters (iv_reads/data_reads) — resolved the G-002
  amplification mechanism

**Demonstrated sufficiency**: this instrumentation enabled every measurement in the
program — protocol matrices, WAF analysis, floor decomposition, batching economics,
read amplification. Cost when disabled: a few relaxed atomic increments per sync
operation — negligible vs the syscalls themselves.

## Residue explicitly rejected (with justification)
- os_signpost/ETW/bpftrace platform integration: the atomic-counter approach already
  answers the program's attribution questions on every platform (it is platform-agnostic
  by construction). Signpost machinery would add platform-specific build complexity for
  marginal benefit — violates the no-unnecessary-abstraction requirement. Respawn
  condition: if production deployments need live external tracing without env-gated
  stderr output.
- formal diagnostics API surface (JS-accessible counters): not needed by any current
  consumer; the stderr output format serves all measurement harnesses. Trivial to add
  if a consumer appears.
- per-phase timing (vs counting): the `sample`-based profiling technique proven in
  session 6-7 provides time attribution with better fidelity and zero code cost.
