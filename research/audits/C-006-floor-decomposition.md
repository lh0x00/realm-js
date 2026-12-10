# C-006 follow-up — encrypted per-commit sync-structure decomposition
**Date**: 2025-12-09 · **Status**: floor decomposed; excess identified — optimization follow-up spawned

## Steady-state instrumentation (pregrown file, no growth, 30 tiny update commits)
```
file_sync=0 barrier=60 enc_sync=90 msync=0
```
Per commit: **2 barriers + 3 enc_syncs = 5 fsync-class operations per tiny encrypted commit**.
Growth-vs-steady-state comparison confirms the excess is NOT growth-related (same
3.0/commit in both phases — earlier growth-phase probe: 93/30 = 3.1).

## Protocol-structure expectation vs observed
Essential commit ordering for encrypted shadow paging:
1. encrypted writeout flush + sync pre-selector (1 enc_sync)
2. selector flip write + ordering barrier (1 barrier)
3. post-selector sync (1 enc_sync)
=> expected essential floor ~2 enc_syncs + 1 barrier = 3 sync-class ops per commit.
**Observed 5 — an excess of ~2 fsync-class operations per commit.**

## Cost arithmetic (validates significance)
encrypted tiny-commit floor measured 0.53ms/commit; 5 fsync-class ops x ~100us each on
this hardware ~= 0.5ms — the floor is ENTIRELY sync-structure dominated. Removing the
2 excess ops projects ~0.3ms/commit (40%+ improvement for encrypted tiny-commit workloads)
WITHOUT any protocol redesign — purely eliminating redundant syncs.

## Follow-up spawned (C-007 candidate — encrypted steady-state sync minimization)
precise questions for implementation session:
1. where do the 2 excess enc_syncs originate? (candidates: writeout-completion sync
   separate from ordering sync; header/metadata channel sync; per-window residue
   despite PATCH 0010 — verify the coalescing actually covers the steady-state path,
   since PATCH 0010 targeted the commit-point path primarily)
2. can the post-selector encrypted sync merge with the barrier for the selector write
   (F_BARRIERFSYNC already provides ordering+sync semantics — an fsync after it may
   be redundant coverage in the same way msync was redundant for plaintext in C-002!)
3. correctness validation must reuse the encrypted crash matrix (8/8 baseline both
   protocols) — encrypted writeout correctness is subtle (IV/ciphertext ordering, G-001)

## Constraint note
msync=0 confirms encrypted writeout bypasses mmap/msync entirely — the minimal2 null
result on encrypted workloads is structural and final; all encrypted optimization must
come from the explicit-writeout sync structure (this task) or crypto cost itself.

## CORRECTION — decisive counter-evidence (same session, immediate follow-up)
minimal2-protocol encrypted steady-state shows **enc_sync=0** per commit (all excess
sync paths flip to flush-only) — yet measured latency is IDENTICAL to legacy
(0.732 vs 0.736ms in the release matrix). Therefore:
1. the 3 legacy enc_syncs per commit are nearly-free in practice: by the time they
   execute, the commit-end barrier has already forced the dirty data durable, so the
   "redundant" fsyncs have almost nothing to wait for. They are structural waste but
   NOT the latency floor driver.
2. **the encrypted floor is NOT sync-count-driven at all**: plaintext minimal2 achieves
   0.135ms/commit with the SAME 2-barrier-per-commit structure — so neither the barrier
   pair nor the excess syncs explain the encrypted 0.73ms. The dominant cost must lie
   in the encrypted writeout structure itself: per-commit write() syscalls through the
   crypto pipeline (vs plaintext zero-copy kernel writeback), AES+HMAC validation cost
   per flush (`validate()` runs on every non-skipped flush in production), or crypto
   setup per commit. This is now a PROFILING question, not a counting question.
3. the C-007 "sync minimization" framing is therefore WRONG as stated — corrected
   follow-up: profile encrypted writeout flush path (Instruments sample of encrypted
   tiny-commit loop) to rank crypto/validation/writeout-syscall/lock-waiting costs.
   The validate()-per-flush path is the first suspect worth source-reviewing.

## PROFILING RESOLUTION (same session — Instruments sample of encrypted tiny-commit loop)
Hot frames by frequency: EncryptedFileMapping::do_flush (47) — dominant; Array::do_write_deep (32);
**refresh_page (28) + AESCryptor::attempt_read (25) + read_barrier (23)** — the writeout path
READS pages back through the crypto pipeline; IVLookupMode (27) — IV chain management.

**Final decomposition verdict**: the encrypted per-commit floor is crypto-pipeline
structural work, not sync operations at all:
1. do_flush dominates — every flush re-processes dirty pages through AES+HMAC
2. the writeout path READS via the crypto layer (refresh_page/attempt_read/read_barrier) —
   IV-chain state must be fetched/validated through encrypted reads before pages can be
   re-encrypted and written — read-write amplification inside the flush path itself
3. validate() is REALM_DEBUG-only — eliminated as production cost
4. sync operations (excess enc_syncs in legacy) are confirmed cost-irrelevant

**Correctly-scoped optimization directions for future encrypted-path work**:
- reduce IV-chain read amplification in the flush path (IV table caching across commits —
  the iv_blocks_read cache already exists per-cryptor; its hit behavior per commit is the
  first thing to examine)
- batch crypto across pages within one flush (CCCryptorReset amortization — G-002 becomes
  relevant again IF profiling shows reset cost significant per page)
- larger transactions remain the correct app-level guidance (measured slope: volume-driven
  cost is identical across modes; the per-commit structural constant is what batching/larger
  transactions amortize)
This investigation chain is now CLOSED with precise scoping — no further counting
experiments needed; implementation requires dedicated encrypted-path session.

## G-002 scoping sharpened (source analysis, session 6 tail)
IV-cache invalidation (`invalidate_ivs` in mark_data_as_possibly_stale) is
CROSS-PROCESS coherence machinery — does not fire per-commit in single-process
workloads, so it is NOT the read-amplification driver.

The reads in the flush path (refresh_page/attempt_read/read_barrier) instead come
from **partial-page read-modify-write**: encrypted pages are 4KB crypto units; when a
commit's dirty data covers only part of a page (array tails, small appends, metadata
updates — i.e. virtually every tiny commit), the flush path must read+decrypt the
existing page content, merge the dirty region, re-encrypt, and write. Tiny commits
therefore pay page-granularity read+decrypt+encrypt+write per touched page even when
the logical writeout is a few hundred bytes.

**G-002 implementation targets, priority order**:
1. dirty-extent tracking: if the writeout path already knows the exact dirty byte
   ranges (it does — writes go through write_and_update_all), full-page-dirty pages
   can skip the read-back entirely. First measurement: what fraction of flush reads
   are for pages that are actually fully-dirty (pure waste) vs genuinely partial
   (structurally required).
2. IV-chain caching across commits is CONFIRMED already-correct for single-process —
   do not re-investigate.
3. CCCryptorReset amortization — tertiary, only after 1 is quantified.

## G-002 measurement phase complete (session 7)
Read classification counters (iv_reads / data_reads through the cryptor):

| workload | iv_reads/commit | data_reads/commit |
|---|---|---|
| 30 tiny updates (pregrown) | 1.5 | 1.2 |
| 30 sync creates (new pages) | 1.2 | 0.23 |
| 20 batched creates | 1.25 total-amortized | 0.25 |

**Mechanism finding**: IV reads dominate and persist even for create-only workloads
writing brand-new pages. New pages don't need prior-content reads — but their IV
entries live in IV blocks covering 64 pages each, so updating one page's IV requires
read-modify-write of the containing block. The cache (`m_iv_blocks_read`) should
cover this within a process — yet reads persist per commit, which indicates the
cache lifetime is bounded by the **per-commit writeout-window lifecycle**: each
commit's GroupWriter creates fresh mapping windows (with fresh cryptor state) and
destroys them at commit end, so every commit re-reads the IV blocks it touches.

**Implementation direction** (deferred to dedicated encrypted session):
persist IV-cache state across commit boundaries — either by caching IV blocks at
the EncryptedFile level (shared across windows) rather than per-window cryptor,
or by reusing writeout windows across commits. Threading/lifetime analysis required;
crash-matrix validation mandatory. Expected value: eliminates ~1-1.5 page reads per
encrypted commit (pread+decrypt+HMAC per page), a component of the 0.53ms floor —
but NOTE: read-cost share of the floor is bounded (pread+AES of 4KB ~ tens of µs),
so the ceiling of this optimization alone is moderate; the floor's remaining
structural cost is the inherent per-commit re-encryption of page-0/IV/metadata chain.

## G-002 implementation-ready scoping (session 7 final investigation)
**Correction to the window-lifecycle hypothesis**: the cryptor is per-FILE
(`AESCryptor cryptor GUARDED_BY(mutex)` in EncryptedFile), persistent across commits —
NOT per-window. The IV cache does not die with writeout windows.

**Actual invalidation mechanism** (verified in source):
`SlabAlloc::rebuild_translations` → `schedule_refresh_of_outdated_encrypted_pages()` →
`EncryptedFile::mark_data_as_possibly_stale()` → `cryptor.invalidate_ivs()` — wholesale
cache wipe (`m_iv_blocks_read` all false). This fires on slab-translation rebuilds,
which happen on version advancement — **including versions advanced by our own
process's commits**. In single-process operation every change is self-caused: our own
writes pass through `get_iv_table` which maintains the in-memory IV buffer coherently,
so re-reading those blocks after self-invalidation is pure waste — explaining the
measured persistent ~1.2-1.5 IV reads per tiny commit.

**Design direction** (implementation-ready):
the invalidation exists for cross-process correctness (another process's writes change
IV blocks on disk). The WriteObserver machinery (`no_concurrent_writer_seen()`) already
detects concurrent external writers for the read path — the same signal can scope the
invalidation: skip or narrow invalidation when no concurrent writer has been seen.
Narrower alternative: track self-written IV blocks and exempt them.
**Correctness burden** (why implementation needs a dedicated session): getting this
wrong means stale-IV reads = HMAC failures = spurious corruption errors or worse.
Validation requires multi-process writer tests + encrypted crash matrix + the full
regression pipeline. Estimated session cost: half a focused session including analysis
of cross-process observer coverage gaps.
