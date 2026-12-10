# G-002 Linux leg closure — OpenSSL per-page key-schedule re-expansion (PATCH 0017)

**Date**: 2025-12-10 · **Platform**: Linux aarch64 (OrbStack) · **Verdict**: defect confirmed real, fixed, validated; measured latency impact negligible because crypto was never the bottleneck

## The defect (canonical G-002's residual leg)

The OpenSSL crypt path passed cipher+key on every page:

```cpp
EVP_CipherInit_ex(m_ctx, EVP_aes_256_cbc(), NULL, m_key.data(), iv, mode)
```

Per OpenSSL semantics, supplying a non-NULL key forces full reinitialization including
AES-256 key-schedule expansion — for every 4KB page, in both directions. The macOS leg
was closed-rejected in session 8 (hardware AES already active, reset cost 0.1% CPU);
the Linux/OpenSSL leg had the real defect the backlog item originally described.

## The fix (PATCH 0017)

Mode-aware key-schedule reuse in `AESCryptor::crypt()`:

- direction change or first use → full init (cipher + key schedule + IV)
- same direction as previous page → `EVP_CipherInit_ex(m_ctx, NULL, NULL, NULL, iv, mode)`:
  reuses existing cipher+key schedule, rotates only the IV — exactly sufficient for
  per-page IV rotation in CBC
- padding disabled in both paths (defensive; cost trivial)
- worst case (alternating directions every page) degrades exactly to old behavior

Correctness argument: EVP output depends only on (cipher, key, iv, plaintext); how the
init is split across calls cannot change output — bit-exact ciphertext parity by
construction. Concurrency semantics unchanged: the shared ctx already required external
serialization in both variants.

## Measurements (linux/arm64, Release build, same container)

encrypted commit latency, 100-commit trials ×5 (ms/commit):

| build | runs | median |
|---|---|---|
| pre-patch | 2.23 2.38 2.21 2.31 4.71 | 2.31 |
| post-patch | 4.28 2.36 2.46 2.49 2.53 | 2.46 |

**No measurable latency change** — honest verdict: key-schedule expansion costs
microseconds per page while commit latency is dominated by ~2ms of sync I/O. Crypto was
never the bottleneck (consistent with the macOS profile: crypto ~3% of CPU). The fix
still eliminates strictly-wasted work, reduces per-page crypto CPU, and closes the
defect class — correct engineering, honestly small benefit.

## Validation

- encrypted crash matrix on Linux with PATCH 0017: **20/20 PASS** (SIGKILL trials,
  enc=true trials exercise the patched crypt path under crash consistency)
- multi-process encrypted hammer (concurrent enc/dec direction interleaving across
  3 processes, ~7,000 decrypting reads): **PASS, zero errors, byte-exact**
- **upstream EncryptedFile suite against PATCH 0017 on Linux: 13/13 PASS, 836,740
  checks** — the gold-standard correctness validation, including IV/observer semantics
  and racing read/write coverage, run against the patched cryptor itself
- prior-session validation re-verified green pre-patch: upstream core suites
  1659/1659 both modes, writeAsync 11/11, regression 7/7

## Closure statement

Canonical G-002 is now fully resolved across platforms: macOS leg closed-rejected with
profiling evidence (hardware AES already active, reset cost 0.1%); Linux/OpenSSL leg
closed-implemented (PATCH 0017) — real defect fixed with bit-exact output guarantee,
validated at crash-matrix + multiproc depth. Performance benefit honestly negligible
on commit latency because sync I/O dominates; the fix eliminates strictly-wasted
per-page key-schedule work.
- cross-read correctness spot-checks in measurement harness: zero bad reads
