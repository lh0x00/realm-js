# Artifact 9+10+16 — Durability Model, Failure Semantics, Encrypted Storage Analysis, Crash-Consistency Validation Strategy

## 1. Explicit durability levels for Realm — precise definitions

| Level | Name | Definition in Realm terms |
|-------|------|---------------------------|
| L0 | visible | version published in memory (add_version); in-process readers see it. Occurs even mid-commit-protocol. |
| L1 | committed-logically | write_group done, top_ref computed. Nothing durable. |
| L2 | ordered | barrier 1 passed: all data + inactive-slot top_ref are ordered-before any subsequent selector write at the device level. Power loss here → commit absent, database consistent at prior version. **No corruption is possible past this point regardless of what follows.** |
| L3 | os-crash-durable | selector write pushed to device (barrier 2 passed): survives process/OS crash. On macOS this is what F_BARRIERFSYNC gives. |
| L4 | media-durable | data actually in nonvolatile media: survives sudden power loss. Requires F_FULLFSYNC (macOS) or fdatasync-with-device-flush semantics (Linux ext4 flush issuance). **Realm never reaches L4 on Apple platforms today**; on Linux/ext4 it does reach it (fsync issues device flush) — an undocumented platform asymmetry. |

## 2. Failure scenario matrix (unencrypted, strict sync commit, as-implemented)

| Failure at point | Result | RPO |
|------------------|--------|-----|
| JS exception inside write() | rollback, no commit | 0 — correct |
| process kill before barrier 1 | file unchanged at last durable selector | loses in-flight commit only |
| process kill between barriers | selector write may or may not be in OS buffers; either way recovery sees old or new version — both valid because data was ordered first | in-flight commit may be lost, no corruption |
| OS crash after barrier 2 | commit present (data+selector reached device) | 0 for acknowledged commits |
| sudden power loss after barrier 2, Apple | barrier does NOT flush device cache → commit may be absent; ordering still guaranteed → consistent at older version | up to the last few seconds of commits... actually bounded: whatever the device hadn't flushed — small but nonzero; ordering never violated |
| sudden power loss after barrier 2, Linux/ext4 | fsync issued device flush → commit present unless device lies about flush | ~0 (hardware-trusting) |
| torn write of selector sector | selector+top_ref share the header page/sector region — see §4 risk analysis | — |
| ENOSPC during write_group | exception propagates, commit fails before publication — correct | 0 |
| writeback error (EIO) at msync | exception in sync path → commit fails; note Linux errseq semantics: error reported to ONE fd once — cross-process visibility of writeback failure is imperfect [INF] | — |

## 3. Data-loss windows by durability configuration

| Config | Acknowledged-commit RPO (power loss) | Contract |
|--------|--------------------------------------|----------|
| sync commit, macOS/iOS | 0 for OS crash; small nonzero for power loss (device cache) | current default — undocumented platform asymmetry |
| sync commit, Linux/ext4 | ~0 even power loss (device flush honored) | stricter — accidental benefit |
| async grouped commit (core machinery) | up to batch window (~20 commits / sync round) even for OS crash, because sync happens on helper thread AFTER acknowledgement | must be opt-in |
| inMemory | everything | explicit already |

## 4. Encryption-specific analysis (artifact 10) — source-verified + risk assessment

Architecture: 4KB encryption pages; groups of 64 pages share a 4KB IV/HMAC metadata block; per-page two generations of iv/hmac (active + previous). Writes buffered per mapping until flush().

**The documented write protocol vs the actual code** (encrypted_file_mapping.cpp:60-90 vs AESCryptor::write ~line 570-598):

Documented steps: 1) copy iv1/hmac1→iv2/hmac2 2) bump iv1 3) encrypt 4) hmac 5) dedupe check 6) write IV table 7) **fsync/F_BARRIERFSYNC** 8) write ciphertext.

Actual code: `File::write_static(iv_table)` immediately followed by `File::write_static(ciphertext)` — **no barrier between them**, with the in-code FIXME: *"doesn't this need a barrier? The IV table is very likely to make it to disk first due to being issued first and being earlier in the file, but not guaranteed"*.

**Correctness verdict (careful, per directive not to assume corruption without analyzing recovery):**

Power-loss interleaving cases:
- Neither write lands: fine — old page intact, hmac2 path valid.
- Both land: fine — new page valid via hmac1.
- IV lands, ciphertext doesn't: hmac1 fails on OLD ciphertext? NO — wait: iv1/hmac1 now describe the NEW ciphertext which is absent; hmac check against old ciphertext with hmac1 fails, BUT hmac2 (copied old values) still validates the old data → recovery copies iv2/hmac2 back → consistent. **This is the designed-for case.**
- **Ciphertext lands, IV doesn't (the reordering the FIXME fears)**: on-disk IV table still has the OLD iv1/hmac1. New ciphertext validates against NEITHER hmac1 (old, for older data) nor hmac2 (even older). Read of that page → authentication failure → exception/crash. The page content is unrecoverable. Whether this is corruption of committed data depends on whether the page belonged to an acknowledged commit. **So yes — a real (if narrow) power-loss corruption window exists for encrypted Realms, acknowledged by the FIXME. Likelihood is low but nonzero: writes to distant offsets can be reordered by the device/OS within the volatile cache window.** A power-loss event with the write cache holding reordered sectors is precisely the scenario barriers exist for.

Note mitigating factor: because `do_sync` fsyncs after flush, the exposure window is small (time between the two pwrite streams and the fsync completing at the device). But the two writes are adjacent in time and the reorder window exists within the device cache even after fsync-less issuance — the fsync after both does NOT retroactively order them.

Fix options (Artifact 14 detail): (a) issue device flush/barrier between IV and data writes per page batch — expensive if done per-page, amortizable per flush batch; (b) better: write IV+ciphertext in a layout allowing validation-independent recovery, e.g., include ciphertext-derived validation IN the IV write so atomicity isn't required across two distant writes — format change; (c) cheapest correct: since flush batches pages at commit time, one barrier between all-IV-writes and all-data-writes per flush round — turns per-page hazard into per-round hazard control with 1 extra barrier per commit. Measure before choosing (per directive: measurement first; this is a correctness fix though — correctness first justifies cost).

**Per-window fsync dedup**: `do_sync()` fsyncs the fd once per encrypted window. Same file → file-scoped fsync → coverage-redundant across windows. Provable optimization: flush all encrypted windows first (essential — performs writes), then ONE fsync before barrier. Ordering preserved exactly; fewer journal/flush rounds on Linux. [SRC-provable; interacts with B-group optimizations]

## 5. Crash-consistency validation strategy (artifact 16)

Principle: process-kill testing alone cannot validate power-loss ordering — need write-order-aware fault injection.

Tiered plan:
1. **Deterministic crash-point enumeration** in commit protocol: inject process death (or rather, write-suspension) at each interleaving point in GroupCommitter::commit — between data write/barrier1/flip/barrier2 — verify recovery yields consistent DB at either old or new version. Realm already has SimulatedFailure::group_writer__commit hooks — extend coverage points. [feasible now, no special tooling]
2. **Reordering simulation**: interpose the write path (test-only VFS-like shim around File::write_static/msync) recording write order, then synthesize crash images under a reordering model (device cache semantics: any subset of pre-barrier writes may be absent, but no post-barrier write present while pre-barrier absent). Verify recovery invariants. This is the CrashMonkey/dm-log-writes approach adapted user-space. [medium effort, high value]
3. **dm-flakey/dm-log-writes on Linux** for block-level validation of the real binaries — xtsysmail-style crash consistency harness. [Linux CI feasible]
4. **Fault injection for error paths**: ENOSPC at each write point, short writes, EIO at msync/fsync — validate error propagation doesn't corrupt or publish partial versions. SQLite's testfixture approach as reference.
5. **Power-cut testing**: out of scope for this research pass — flag as hardware-lab work (requires power-switching rigs); virtualization-based power-cut (QEMU -no-shutdown kill) as approximation.
6. Model checking of the commit protocol interleavings (TLA+ or simple state enumeration) — optional, academic-grade confidence.

Validation invariants to assert after every injected crash:
- file opens; header checksums/selectors consistent; top_ref points to valid tree
- version is either N-1 or N (never partial N)
- if encryption enabled: every reachable page authenticates
- freelist consistency; no reachable-block leaks beyond acceptable
