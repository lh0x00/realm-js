# E-003 closure — mmap vs pread read-path comparison (Linux) + E-001 fault characterization

**Date**: 2025-12-10 · **Platform**: Linux aarch64 (OrbStack, kernel 7.2.12) · **Verdict**: mmap architecture validated; no read-path mitigation justified

## Measurement

C probe (`/work/mmappread.c` in container): 64MB file, 4KB pages, warm page cache,
random + sequential access patterns, 3 repetitions, fault counts via getrusage.

| pattern | mmap | pread | ratio |
|---|---|---|---|
| random access | 0.08-0.35 µs/access | 0.53-0.57 µs/access | **pread 5-7× slower** |
| sequential scan | 0.032-0.036 µs/page | 0.26 µs/page | **pread 7-8× slower** |

Fault behavior (E-001 partial characterization): ~480 minor faults per 20,000 random
accesses once warm — over 97% of reads hit already-mapped pages; zero major faults in
warm-cache operation. Minor-fault cost (~1 per 40+ accesses) is structurally cheaper
than one syscall per access (pread pays a syscall even on cache hits).

## Verdict

**E-003 CLOSED**: realm's mmap-based read architecture is correct on Linux. The fault-
based path wins because (a) warm accesses are pure memory reads with zero syscall
overhead, (b) the kernel batches fault handling around access locality, (c) pread pays
syscall entry/exit per page even when data is in cache. No pread-style redesign or
read-path mitigation is justified. Mobile memory-pressure caveats (window eviction
under pressure) remain a mobile-device question, not a Linux-kernel question.

**E-001 partial**: fault rates characterized on Linux for warm operation (very low —
window reuse effective). The full window-geometry tuning question (16 windows × size
vs working-set distributions) remains open in principle, but the measured low fault
pressure removes urgency; no geometry change is justified by this evidence. Honest
status: partially-closed with Linux evidence; device-specific working-set validation
remains platform-blocked.
