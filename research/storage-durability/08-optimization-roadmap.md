# Artifact 14+15+17 — Prioritized Optimization Opportunities, Risk Assessment, Incremental Roadmap

Evidence legend: [MEAS] measured · [SRC] source-verified · [SPEC] spec-guaranteed · [INF] inference · [UNV] hypothesis.

## Tier 0 — Correctness fixes (precede all optimization)

### FIX-1: Encryption IV/ciphertext write-ordering hazard — CONFIRMED ISSUE
- What: AESCryptor::write issues IV-table write then ciphertext write with no ordering barrier (encrypted_file_mapping.cpp FIXME at ~line 589). Reordered landing → page unrecoverable after power loss (analysis in Artifact 9 §4).
- Fix: per flush round (not per page): write all IV-table updates for the batch → one ordering barrier → write ciphertext pages. Cost: at most +1 barrier per commit (often shares existing rounds). [SRC-confirmed hazard; fix design INF]
- Risk: negligible — strictly strengthens guarantees. Do first. Validation: reordering fault injection (Artifact 16 tier 2).

## Tier 1 — Binding-only, no core changes, no contract changes (largest ROI)

### OPT-1: Expose async grouped commits to JavaScript — impact: up to 20× amortization + JS-thread unblocking [SRC+MEAS]
- Machinery exists and is production-used by other SDKs: `async_begin_transaction` / `async_commit_transaction(allow_grouping)` / batch ≤20 commits per sync round / helper-thread `complete_async_commit`. realm-js binds only the synchronous triple.
- Work: extend js_opt_in_spec.yml binding; scheduler integration (React Native + Node); surface as `realm.writeAsync(fn)` + optionally `commitTransaction({mode})`; completion callbacks mapped to JS promises.
- Contract change: acknowledgement no longer implies durability — power/OS-crash can drop up-to-batch-window of async commits. **Must be opt-in API, documented. Default sync path unchanged.** No file-format change; interoperable.
- Measured proxy for benefit: amortized sync cost/commit 256µs → ~13-26µs at batch 10-20 (E1 vs grouped measurement), plus zero JS-thread blocking for the sync portion.
- Risk: low-medium — machinery is battle-tested in-core; risk is binding lifecycle correctness (callback ordering, session close during pending sync — transaction.cpp already handles prepare_for_close states).

### OPT-2: Document/enable transaction batching at app level — zero-cost educational win
- Multiple mutations per write() amortize the fixed 2-barrier cost. No code change needed; add guidance + lint-friendly patterns. [INF]

## Tier 2 — Core micro-optimizations, contract-preserving (same durability guarantees)

### OPT-3: Eliminate coverage-redundant msync rounds — measured 4.5× on macOS small commits [MEAS+SRC]
- Evidence: fsync covers mmap dirt on macOS (measured A1/A2) and Linux (SRC: same address_space, file_write_and_wait_range); F_BARRIERFSYNC includes writeout on macOS (measured C/D). On Linux, msync(MS_SYNC) per window is a full fdatasync-equivalent per window — pure serialization loss when a file-wide fsync follows in the same commit.
- Design: replace per-window msync(MS_SYNC) + barrier sequence with platform-specific minimal protocol:
  - macOS/iOS: data writeout is folded into barrier 1 (proven) — msync rounds droppable for coverage; optionally keep msync(MS_ASYNC) as pipelining start for large commits [UNV — measure].
  - Linux/Android: replace msync(MS_SYNC) with `sync_file_range(WRITE)` pipelining kicks (no wait, no per-window journal/flush) + single file-wide fsync as the ordering point. Preserves early-writeback benefit, removes N serialized fdatasync-equivalents. [SRC]
  - Windows: FlushViewOfFile per window is already the writeout step; keep but dedupe adjacent ranges [INF].
- Correctness constraint honored: ordering point X (Artifact 1 §3) is established by the file-wide sync+barrier, not by the per-window rounds. **Do NOT remove ordering barriers themselves.** Redundancy elimination applies only to operations proven coverage-subsumed by a later operation in the same commit, on the same file, before the same ordering point.
- Risk: LOW but platform-divergent — must be validated per-platform with crash-injection matrix; keep compile-time fallback to legacy path.

### OPT-4: Encrypted-commit fsync deduplication [SRC-provable]
- Flush all encrypted windows (essential — performs actual writes), then ONE fsync per file before barrier 1 instead of one per window inside each do_sync. Same ordering, fewer flush rounds. For mobile windowing (1MB × N) the saving multiplies. Risk: low — file-scoped semantics provable.

### OPT-5: Dirty-granularity instead of window-granularity sync ranges
- Track dirty subranges within windows (write barriers already intercept every write for encryption support — hooking point exists) so writeout work covers only dirty extents. Benefits the writeout phase on all platforms; matters most for 1MB mobile windows. [INF — needs measurement; interacts with OPT-3 design]

### OPT-6: Preallocate / fallocate file growth on Linux/Android
- Converts per-commit file-extension metadata (ext4 journal commits!) into one-time cost; reduces fragmentation; eliminates a class of hidden journal work per commit. Evaluate `fallocate` at open/extend time with chunked geometric growth. APFS/NTFS: less benefit, skip or test. [INF — strong for ext4; measure]

### OPT-7: Linux barrier primitive truth — use fdatasync where fsync suffices
- Realm uses fsync for barrier() on POSIX; fdatasync skips timestamp-only inode metadata flush. Realm commits don't meaningfully depend on mtime persistence. Small win, zero risk. [SRC-spec POSIX distinction]

## Tier 3 — Contract-extending durability tiers (opt-in, documented)

### OPT-8: Explicit durability policies for realm-js — mirror SQLite synchronous/LMDB flags
- Candidates (names are research candidates, not API): `strict` (current behavior), `grouped` (async batching — OPT-1 under the hood), `deferred`/relaxed (skip or defer barrier 2 — commit visible, consistency preserved, last-commit-loss window on crash), `periodic` (background thread syncs every T ms — durability watermark exposed to app), `memoryOnly` (exists).
- Each tier documented with exact RPO and failure semantics from Artifact 9 — no silent weakening; default stays strict.
- Durability watermark (WiredTiger-style "stable version") lets apps observe how far persistence has advanced — reconciles async commits with app-level checkpointing logic. [INF design]
- Risk: API design care needed; underlying mechanics already exist in core.

## Tier 4 — Architectural (only after Tier 1-3 measured; explicitly not premature)

### OPT-9: Append-only checksummed commit records (WAL-inspired single-sync strict commit)
- Replace in-place selector flip with appended commit record whose validity is checksum-provable (covering header/top_ref, ideally chained over page hashes in encrypted mode which already has HMACs). Collapses strict commit from 2 ordering barriers to 1 sync — the SQLite structural advantage — with theoretical floor near WAL-style 24-34µs vs current-minimal 57µs on macOS [MEAS-based projection, UNV].
- Cost: file-format change, recovery redesign, migration path, checksum coverage problem for unencrypted data pages (no per-page integrity today — mitigations: accept ordering reliance for data but checksums for commit record only — partial benefit analysis required).
- Verdict per directive principles: **do not start until Tier 1-3 benefits are measured and found insufficient.** The bar is high because CoW already avoids in-place data overwrites.

### OPT-10: Hybrid write path — explicit pwritev for commit-critical small writes
- LMDB evidence: vectored writes for dirty pages give explicit control; for Realm the header/commit path is tiny. Consider mmap for bulk data + pwrite for header — smaller msync surface. Marginal after OPT-3; re-evaluate then. [INF]

## Interaction matrix (important — optimizations are not independent)

- OPT-3 reduces cost of sync commits; OPT-1 amortizes them — combined effect multiplies (cheaper AND rarer sync rounds).
- OPT-4/OPT-5 shrink the work inside each round; FIX-1 may add a barrier — net for encrypted commits still positive after dedup.
- OPT-6 removes hidden journal costs, compounding with OPT-3 on ext4.
- OPT-9 subsumes much of OPT-3/OPT-8 motivation — sequence deliberately.

## Risk assessment summary

| Item | Correctness risk | Compat risk | Reversibility |
|------|-----------------|-------------|---------------|
| FIX-1 | fixes risk | none | n/a |
| OPT-1 | low (core-tested machinery) | none — opt-in API | full |
| OPT-3 | medium — platform divergence, needs crash-matrix validation + fallback flag | none — same protocol semantics | runtime-flaggable |
| OPT-4/5/6/7 | low | none | full |
| OPT-8 | none if opt-in+documented | API surface growth | full |
| OPT-9 | high — format+recovery | migration required | poor — deliberate gating |

## Incremental roadmap

1. Phase 0: FIX-1 + crash-injection harness v1 (deterministic commit-point injection). Baseline benchmark suite on macOS+Android+Linux.
2. Phase 1: OPT-1 binding (writeAsync) — biggest user-visible win, no core risk. Ship behind feature flag with devtools.
3. Phase 2: OPT-4 (encrypted dedup) + OPT-7 (fdatasync) — small, safe, measurable.
4. Phase 3: OPT-3 platform-minimal sync protocol behind runtime flag; validate with crash matrix on ext4/F2FS/APFS/NTFS; measure on real devices including low-end Android (eMMC/UFS variance).
5. Phase 4: OPT-8 durability tiers API + watermark; OPT-6 preallocation where proven.
6. Phase 5: evaluate remaining gap vs theoretical floor; only then consider OPT-9 with full design doc.

Each phase ships independently and is measurable against the Artifact 12 baseline.
