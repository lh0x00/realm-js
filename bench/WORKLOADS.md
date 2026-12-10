# bench/WORKLOADS.md — frozen workload definitions (baseline-v1)
Frozen 2025-12-09. ANY change to sizes/seeds/schema/iteration counts invalidates comparability with baseline-v1 — such a change requires a new baseline tag.

Schema: Item{ id:int PK, value:int, payload:string, flag:bool, created:date }. All workloads pre-populate 2000 uniform objects (payload 32 chars, value = id%50).

| ID | Definition | Captures |
|----|-----------|----------|
| W1 | 1 tiny object (32B payload) per commit ×300 iter | small-commit latency: commit path + durability cost dominant |
| W2 | 1000 objects per commit ×50 iter | batched write throughput, page allocation/copy cost |
| W3 | alternating write/read ×300 | mixed workload interference |
| W4 | one 64KB payload per commit ×100 | large-value path, multi-page write amplification |
| W5 | random primaryKey reads ×300 (LCG seed 42) | read path: mapping/lookup cost |
| W6 | filtered range query value∈[10,20) + full iterate ×100 | query + materialization |
| W7 | create + delete (200-window lag) per commit ×300 | churn: free-space reclamation pressure |

Matrix: each workload × {plain, encrypted-AES-256}. Fixed key per open (keygen not measured).
Iteration counts: warmup 30 / measured 300 unless overridden above.
Environment capture: platform/arch/cpu/node/realm-js versions embedded in every result file.
