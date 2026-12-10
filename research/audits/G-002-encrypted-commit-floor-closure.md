# G-002 closure — encrypted commit-floor: IV-cache invalidation narrowed with coherence proof (PATCH 0013)

## Status: RESOLVED — implemented, correctness-validated, benefit honestly characterized

## The defect

Every version advancement — including ones caused by our own commits — triggered
`SlabAlloc::schedule_refresh_of_outdated_encrypted_pages()` →
`EncryptedFile::mark_data_as_possibly_stale()` → `cryptor.invalidate_ivs()`,
blanket-invalidating the entire IV-block cache and marking all up-to-date pages
StaleIV. Measured cost (PATCH 0012b counters): ~1.5 IV-block reads + ~1.2 data-page
reads per tiny commit in single-process steady state, where the invalidation is
**always waste** — our own writes maintain the cache coherently by construction
(`encrypt_and_write_iv` mutates the cached IV entry in place via `get_iv_table`,
and those exact bytes are what reach disk).

## The fix (PATCH 0013, 63 lines across 3 files)

Counter-equality coherence proof:

1. `write_counter` in shared memory (interprocess, `std::atomic<uint64_t>`) is
   incremented — via `mark_page_for_writing`/`clear_writing_marker` — on **every
   encrypted page write in every process**. Verified: the production writeout path
   always passes the observer (`db.cpp:2602`, GroupWriter construction); no
   production write can bypass the counter.
2. After each write completion (`unmark()`), the DB-level
   `EncryptionMarkerObserver` captures the counter as a coherence token — cache ==
   disk exactly at that moment.
3. `EncryptedFile::mark_data_as_possibly_stale()` consults
   `observer->iv_cache_proven_coherent()` before invalidating. Counter equality
   proves zero intervening writes anywhere → the cached state is exactly what is
   on disk → invalidation skipped. Any doubt (no observer, counter mismatch,
   in-flight external write) falls through to the original unconditional
   invalidation, which is always correct.
4. Kill-switch `REALM_IV_CACHE_INVALIDATE_ALWAYS=1` restores pre-patch behavior
   (used for same-binary A/B measurement; production escape hatch).

## Design iteration: deadlock found and fixed before it shipped

The first implementation read the counter through `vm.observe_writer()`, which
acquires the non-recursive interprocess `m_info_mutex` — but invalidation can fire
during version advancement with version-manager locks already held → deterministic
deadlock (reproduced as a hang in the first latency probe). Fixed by reading the
counter lock-free: it is already `std::atomic` in shared memory; the mutex in
`observe_writer()` exists only to snapshot the counter consistently together with
`writing_page_offset`, which this proof does not need. The final implementation
performs only atomic loads — no lock-order interaction at all.

## Correctness argument

1. Counter equality ⟹ zero writes anywhere since the coherence token was captured
   (monotonic counter, incremented at least once per page write by any process,
   including in-progress writes which increment at `mark` before touching disk).
2. Zero intervening writes ⟹ on-disk IV blocks and pages unchanged since a moment
   when cache == disk ⟹ cache still coherent. ∎
3. Failure directions are all conservative: crashes mid-write (counter permanently
   ahead → always invalidate), markerless test paths (no captures → mismatch →
   invalidate), missing observer (invalidate).
4. Crash consistency is structurally unaffected: the change alters only volatile
   cache management, never write ordering, write content, or durability points.

## Validation evidence

| check | result |
|---|---|
| IV reads, 30-commit steady state | **35 → 1** (97% eliminated; remainder is first-touch) |
| A/B isolation (kill-switch arm) | invalidation-always arm reproduces original 35 — mechanism isolated |
| Multi-process alternating writers | PASS — 30 objects cross-verified byte-exact, zero corruption/errors |
| 3-process concurrent hammer (no sleeps) | PASS — 120 writes, ~7,300 decrypting reads, zero errors |
| writeAsync regression | 11/11 PASS |
| Encrypted crash matrix + full regression | see regression-matrix log |

## Honest benefit characterization

Latency A/B (same binary, interleaved trials): medians up to 1.28× apart but
minimum-time trials identical (1.01×). Interpretation: on this host the eliminated
reads were cheap page-cache hits (~µs each) and do not dominate the 0.5-0.7ms
encrypted commit floor — consistent with the earlier profiling verdict that the
floor is crypto-pipeline structural work (re-encryption, do_flush), not reads.

The elimination is nevertheless real system work removed: 2 fewer pread+decrypt+HMAC
rounds per commit. This matters where reads are not free — memory pressure evicting
page cache, flash-backed mobile storage with real I/O latency, wide commits touching
many IV blocks — even though it does not move the median on a calm desktop. Shipped
as a correctness-preserving efficiency improvement with conservative fallback
semantics everywhere, not as a latency win.

## What was NOT done (and why)

The larger floor component — page-granularity read-modify-write re-encryption for
small dirty extents — remains. That requires dirty-extent tracking inside the
cryptor write path, a substantially deeper change with its own correctness surface
(ciphertext integrity over partial pages). Given the measured dominance analysis,
it is the only remaining lever on the encrypted floor and is recorded as a
follow-up candidate, not implemented in this budget.
