# J-003 zero-copy transfer audit — closure
**Date**: 2025-12-09 · release build, size-gradient measurement

## Copy behavior confirmed — scaling measurement

| size | realm string read | realm binary read | rate interpretation |
|---|---|---|---|
| 100B | 0.5µs | 0.5µs | boundary fixed cost dominates |
| 10KB | 1.5µs | 1.2µs | linear regime entered |
| 1MB | 170µs | 79µs | string ~6GB/s; binary ~12GB/s |

1. both paths scale linearly — **copy confirmed everywhere; no zero-copy exists**
2. string costs 2x binary at size: UTF8 transcoding + length scanning vs raw memcpy
3. binary at 12GB/s ≈ memcpy rate — the binary path is already copy-optimal;
   the only improvement would be eliminating the copy entirely

## Zero-copy feasibility verdict — architecturally BLOCKED in this fork
The correctness constraint is decisive: realm data is mmap-backed and version-pinned.
Sharing backing stores with JS ArrayBuffers would expose memory that:
- mutates visibility semantics (live versioned data must not leak across versions —
  snapshot isolation is the core object contract)
- can be unmapped/remapped by window management (dangling backing stores)

Safe zero-copy requires immutable snapshot semantics — i.e. the frozen-object
machinery that **does not exist in this branch** (D-003 established: stripped
upstream). Therefore zero-copy transfer is not merely unjustified but structurally
unimplementable here without reintroducing the entire freeze architecture.

**Residual smaller finding — string transcoding cost**: the 2x string-vs-binary gap
means large-string-heavy workloads pay transcoding per access per row. Mitigations
are app-level (avoid repeated re-reads — hoist values) or covered by J-005 bulk
extraction (single conversion pass). No binding-layer fix appropriate.

**Verdict: REJECTED for implementation — documented with evidence.**
J-002 bulk-insert feasibility remains open as the last J-domain item.
