# VALIDATION — verification infrastructure and reproduction commands

## Final expansion (session 11, 2025-12-10) — architecture-doubled + pressure dimension

| validation | platform | result |
|---|---|---|
| upstream core suite + PATCH 0017 | linux/arm64 | **1659/1659, 134M checks** |
| upstream core suite + PATCH 0017 | linux/x86_64 | **1659/1659, 150M checks** |
| EncryptedFile suite (crypt arch-sensitivity) | linux/x86_64 | **13/13, 836,740 checks — identical to arm64** |
| crash matrix under 5GB mlocked memory pressure, minimal2 | linux/arm64 | **20/20 PASS (18/20 acked>0)** |
| crash matrix under 5GB mlocked memory pressure, legacy | linux/arm64 | **20/20 PASS (20/20 acked>0)** |
| memory-pressure latency matrix (corrected harness) | linux/arm64 | medians resilient; minimal2 2.3x better than legacy under pressure (writeback-momentum synergy) |
| K-003 thread audit runtime leg | linux/arm64 | uniform prio=20/nice=0 all threads; no tuning justified |

Memory-ordering note: aarch64's weak ordering is the stricter test for PATCH 0013's
lock-free coherence proof; x86_64 TSO passing is the confirming direction. Coverage
sound both ways.

Platform validation matrix final state: macOS arm64 FULL · linux/arm64 FULL ·
linux/x86_64 FULL · Windows BLOCKED · iOS/Android device legs BLOCKED.


Canonical verification layers (all green as of session 9, 2025-12-11):

| layer | suite | result |
|---|---|---|
| upstream core (plain) | realm-tests | 1660/1660 — 99.7M checks |
| upstream core (encrypted-forced) | UNITTEST_ENCRYPT_ALL=1 | 1660/1660 — 95.3M checks |
| upstream object-store | realm-object-store-tests | 324/324 — 446k assertions |
| regression matrix | bench/regression-matrix.mjs | 7/7 suites green |
| realm-js unit | packages/realm tests | 439/439 |
| writeAsync | bench/test-writeasync.mjs | 11/11 |
| plainValues | bench/test-plainvalues.mjs | 10/10 |
| crash matrices | kill-matrix both protocols | 6/6 each |


## 2025-12-11 — upstream core suite verification (session 9)

The full upstream realm-core test suites now run green against the fully patched fork
(through PATCH 0014). Reproduction:

```bash
# one-time setup
cd packages/realm/bindgen/vendor/realm-core
git submodule update --init test/external/catch src/external/sha-1 src/external/sha-2
mkdir -p /tmp/core-test-build && cd /tmp/core-test-build
cmake <core-path> -DCMAKE_BUILD_TYPE=Release -DREALM_ENABLE_SYNC=OFF -DCMAKE_OSX_ARCHITECTURES=arm64
cmake --build . --target CoreTests -j 10
cmake --build . --target ObjectStoreTests -j 10

# runs (results on M-series host)
cd test && UNITTEST_THREADS=8 ./realm-tests.app/Contents/MacOS/realm-tests
#   -> All 1660 tests passed (99,744,979 checks) in 27.1s
UNITTEST_ENCRYPT_ALL=1 UNITTEST_THREADS=8 ./realm-tests.app/Contents/MacOS/realm-tests
#   -> All 1660 tests passed (95,341,231 checks) in 30.0s
cd object-store && ./realm-object-store-tests.app/Contents/MacOS/realm-object-store-tests
#   -> All tests passed (446,426 assertions in 324 test cases) in 23.6s
```

Layer coverage: allocator/freelist, transactions, group_writer/sync-protocol,
encryption (13/13 EncryptedFile incl. observer/IV-reread semantics), shared_realm,
async transactions, collections, notifications.

## 2025-12-11 — sustained-load soak (session 9 final)

`bench/soak-mixed.mjs` — 4-minute encrypted mixed workload:
35,382 sync + 34,211 writeAsync commits, zero errors, zero unresolved promises,
1.6M reads, 69,729 notifications, zero corruption. PASS.
