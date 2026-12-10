# G-002 verdict — hardware-accelerated AES: REJECTED on macOS with measured evidence

## Verdict: premise does not apply on Apple platforms; crypto is not the bottleneck

Sample-profiled an encrypted write loop (2679 samples, 5s, release build, macOS ARM64):

| frame | samples | share |
|---|---|---|
| pwrite syscalls | 207 | 7.7% |
| cchmac* (HMAC total) | 57 | 2.1% |
| CCCryptorUpdate (AES-CBC core) | 24 | 0.9% |
| **ccaes* frames in libcorecrypto** | 23 | 0.9% |
| **CCCryptorReset (per-page)** | 2 | **0.1%** |

## Findings against each premise element

1. **"absence of hardware acceleration"** — FALSE on macOS. The profile shows
   `ccaes*` frames inside libcorecrypto: CommonCrypto already executes AES on the
   ARMv8 crypto extensions. No intrinsics exist in Realm's sources because none
   are needed — the platform library is the hardware path.
2. **"per-page cipher reinitialization — full key schedule expansion per page"** —
   FALSE on the Apple path. `CCCryptorCreate` runs once per AESCryptor lifetime
   (encrypted_file_mapping.cpp:300-301); the per-page `CCCryptorReset` resets only
   IV/chaining state. Measured cost of that reset: **0.1% of total CPU** — even
   eliminating it entirely is below measurement noise.
3. **"crypto-bound portions could improve 3-10×"** — meaningless here: ALL crypto
   combined (AES 1.0% + HMAC 2.1%) is ~3% of encrypted-write CPU. Infinite crypto
   speedup would cap at ~3% end-to-end. The encrypted commit floor is structural
   (pwrite syscalls 7.7%, writeout pipeline, read-modify-write merge — see
   C-006-floor-decomposition.md), not crypto-throughput-bound.

## Residual platform caveat

The Linux/OpenSSL path may still carry the true reinit defect
(`EVP_CipherInit_ex` with key per page) — not verifiable from this host
(platform-blocked, same as E-001/F-001 legs). If a Linux leg ever runs, check
whether `EVP_CipherInit_ex(ctx, NULL, NULL, key, iv)` semantics are already used
(cheap) vs full re-init with algorithm lookup (expensive). Windows BCrypt is
similarly unverified. Both legs recorded as platform-blocked follow-ups, not open
defects on evidence.

## Acceptance resolution

Acceptance demanded ≥3× crypto throughput or documented evidence capping the win.
The cap is documented: 0.1% (Reset elimination) to ~3% (all crypto elimination,
impossible). Task closed-rejected for macOS; platform-blocked legs noted.

## Relationship note (bookkeeping correction)

PATCH 0013 (IV-cache invalidation narrowing, committed earlier this session) belongs
to the C-006/C-007 encrypted-floor lineage, NOT to canonical G-002. Earlier session
notes conflated them; the closure doc G-002-encrypted-commit-floor-closure.md
describes PATCH 0013 accurately under the floor-investigation umbrella. Canonical
G-002 is closed by THIS document.
