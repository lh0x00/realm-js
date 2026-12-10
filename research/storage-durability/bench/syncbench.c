// syncbench.c — measure persistence primitive costs on macOS/APFS
// Build: clang -O2 -Wall -o syncbench syncbench.c
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <errno.h>
#include <math.h>

static double now_us(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1e6 + ts.tv_nsec / 1e3;
}

static int cmp_dbl(const void *a, const void *b) {
    double x = *(const double*)a, y = *(const double*)b;
    return (x > y) - (x < y);
}

static void report(const char *name, double *samples, int n) {
    qsort(samples, n, sizeof(double), cmp_dbl);
    double sum = 0;
    for (int i = 0; i < n; i++) sum += samples[i];
    printf("%-52s p50=%8.1fus p95=%8.1fus p99=%8.1fus mean=%8.1fus min=%8.1fus\n",
           name, samples[n/2], samples[(int)(n*0.95)], samples[(int)(n*0.99)], sum/n, samples[0]);
}

#define ITERS 200
#define WARMUP 20
#define FILEPATH_TMPL "/tmp/db-analysis/bench/testfile_XXXXXX"

static char *make_file(size_t size) {
    char *path = strdup(FILEPATH_TMPL);
    int fd = mkstemp(path);
    if (fd < 0) { perror("mkstemp"); exit(1); }
    if (ftruncate(fd, size) != 0) { perror("ftruncate"); exit(1); }
    close(fd);
    return path;
}

// fill buffer with pseudo-random data
static void fill(char *buf, size_t len, unsigned seed) {
    unsigned x = seed ? seed : 1;
    for (size_t i = 0; i < len; i++) {
        x = x * 1103515245 + 12345;
        buf[i] = (char)(x >> 16);
    }
}

int main(void) {
    printf("syncbench: macOS persistence primitive costs (iters=%d, page=%d)\n", ITERS, getpagesize());
    double samples[ITERS];
    static char databuf[1 << 20];
    fill(databuf, sizeof(databuf), 42);

    // ---- Test 1: pwrite 16KB + fsync ----
    {
        char *path = make_file(1 << 20);
        int fd = open(path, O_RDWR);
        for (int i = 0; i < WARMUP; i++) { pwrite(fd, databuf, 16384, 0); fsync(fd); }
        for (int i = 0; i < ITERS; i++) {
            pwrite(fd, databuf, 16384, 0);
            double t0 = now_us();
            fsync(fd);
            samples[i] = now_us() - t0;
        }
        report("pwrite(16KB) + fsync [sync only]", samples, ITERS);
        close(fd); unlink(path); free(path);
    }

    // ---- Test 2: pwrite 16KB + F_FULLFSYNC ----
    {
        char *path = make_file(1 << 20);
        int fd = open(path, O_RDWR);
        for (int i = 0; i < WARMUP; i++) { pwrite(fd, databuf, 16384, 0); fcntl(fd, F_FULLFSYNC); }
        for (int i = 0; i < ITERS; i++) {
            pwrite(fd, databuf, 16384, 0);
            double t0 = now_us();
            fcntl(fd, F_FULLFSYNC);
            samples[i] = now_us() - t0;
        }
        report("pwrite(16KB) + F_FULLFSYNC [sync only]", samples, ITERS);
        close(fd); unlink(path); free(path);
    }

    // ---- Test 3: pwrite 16KB + F_BARRIERFSYNC ----
    {
        char *path = make_file(1 << 20);
        int fd = open(path, O_RDWR);
        int rc = 0;
        for (int i = 0; i < WARMUP; i++) { pwrite(fd, databuf, 16384, 0); rc = fcntl(fd, F_BARRIERFSYNC); }
        for (int i = 0; i < ITERS; i++) {
            pwrite(fd, databuf, 16384, 0);
            double t0 = now_us();
            rc = fcntl(fd, F_BARRIERFSYNC);
            samples[i] = now_us() - t0;
        }
        report("pwrite(16KB) + F_BARRIERFSYNC [sync only]", samples, ITERS);
        if (rc) printf("  (note: F_BARRIERFSYNC rc=%d errno=%d)\n", rc, errno);
        close(fd); unlink(path); free(path);
    }

    // ---- Test 4: pwrite 16KB + fdatasync ----
    {
        char *path = make_file(1 << 20);
        int fd = open(path, O_RDWR);
        for (int i = 0; i < WARMUP; i++) { pwrite(fd, databuf, 16384, 0); fdatasync(fd); }
        for (int i = 0; i < ITERS; i++) {
            pwrite(fd, databuf, 16384, 0);
            double t0 = now_us();
            fdatasync(fd);
            samples[i] = now_us() - t0;
        }
        report("pwrite(16KB) + fdatasync [sync only]", samples, ITERS);
        close(fd); unlink(path); free(path);
    }

    // ---- Test 5: fsync with NO dirty data (empty cost baseline) ----
    {
        char *path = make_file(1 << 20);
        int fd = open(path, O_RDWR);
        fsync(fd);
        for (int i = 0; i < ITERS; i++) {
            double t0 = now_us();
            fsync(fd);
            samples[i] = now_us() - t0;
        }
        report("fsync with no dirty data", samples, ITERS);
        close(fd); unlink(path); free(path);
    }

    // ---- Test 6: F_BARRIERFSYNC with no dirty data ----
    {
        char *path = make_file(1 << 20);
        int fd = open(path, O_RDWR);
        fsync(fd);
        for (int i = 0; i < ITERS; i++) {
            double t0 = now_us();
            fcntl(fd, F_BARRIERFSYNC);
            samples[i] = now_us() - t0;
        }
        report("F_BARRIERFSYNC with no dirty data", samples, ITERS);
        close(fd); unlink(path); free(path);
    }

    // ---- Test 7: F_FULLFSYNC with no dirty data ----
    {
        char *path = make_file(1 << 20);
        int fd = open(path, O_RDWR);
        fcntl(fd, F_FULLFSYNC);
        for (int i = 0; i < ITERS; i++) {
            double t0 = now_us();
            fcntl(fd, F_FULLFSYNC);
            samples[i] = now_us() - t0;
        }
        report("F_FULLFSYNC with no dirty data", samples, ITERS);
        close(fd); unlink(path); free(path);
    }

    // ---- Test 8: mmap dirty 16KB + msync(MS_SYNC) ----
    {
        char *path = make_file(1 << 20);
        int fd = open(path, O_RDWR);
        char *map = mmap(NULL, 1 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        if (map == MAP_FAILED) { perror("mmap"); exit(1); }
        for (int i = 0; i < WARMUP; i++) { memcpy(map, databuf, 16384); msync(map, 16384, MS_SYNC); }
        for (int i = 0; i < ITERS; i++) {
            memcpy(map, databuf, 16384);
            double t0 = now_us();
            msync(map, 16384, MS_SYNC);
            samples[i] = now_us() - t0;
        }
        report("mmap dirty(16KB) + msync(MS_SYNC) [msync only]", samples, ITERS);
        munmap(map, 1 << 20); close(fd); unlink(path); free(path);
    }

    // ---- Test 9: mmap dirty 16KB + msync(MS_SYNC) + F_BARRIERFSYNC ----
    {
        char *path = make_file(1 << 20);
        int fd = open(path, O_RDWR);
        char *map = mmap(NULL, 1 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        for (int i = 0; i < WARMUP; i++) { memcpy(map, databuf, 16384); msync(map, 16384, MS_SYNC); fcntl(fd, F_BARRIERFSYNC); }
        for (int i = 0; i < ITERS; i++) {
            memcpy(map, databuf, 16384);
            double t0 = now_us();
            msync(map, 16384, MS_SYNC);
            fcntl(fd, F_BARRIERFSYNC);
            samples[i] = now_us() - t0;
        }
        report("mmap dirty(16KB) + msync + F_BARRIERFSYNC [both]", samples, ITERS);
        munmap(map, 1 << 20); close(fd); unlink(path); free(path);
    }

    // ---- Test 10: mmap dirty 1MB + msync(MS_SYNC) of 1MB ----
    {
        char *path = make_file(1 << 20);
        int fd = open(path, O_RDWR);
        char *map = mmap(NULL, 1 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        for (int i = 0; i < WARMUP; i++) { memcpy(map, databuf, 1 << 20); msync(map, 1 << 20, MS_SYNC); }
        for (int i = 0; i < ITERS; i++) {
            memcpy(map, databuf, 1 << 20);
            double t0 = now_us();
            msync(map, 1 << 20, MS_SYNC);
            samples[i] = now_us() - t0;
        }
        report("mmap dirty(1MB) + msync(MS_SYNC) 1MB [msync only]", samples, ITERS);
        munmap(map, 1 << 20); close(fd); unlink(path); free(path);
    }

    // ---- Test 11: REALM-STYLE COMMIT — 2 windows data + 2x(msync+barrier) + selector flip ----
    // Simulates: write dirty data in 2 scattered windows, msync each, barrier, write header, msync, barrier
    {
        char *path = make_file(4 << 20);
        int fd = open(path, O_RDWR);
        char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        size_t offA = 0;            // window A (data at file start, like header area)
        size_t offB = 2 << 20;      // window B (data at 2MB, scattered write)
        for (int i = 0; i < WARMUP+ITERS; i++) {
            // data writes: 16KB in each of two windows
            memcpy(map + offA + 16384, databuf, 16384);
            memcpy(map + offB, databuf, 16384);
            double t0 = now_us();
            msync(map + offA, 1 << 20, MS_SYNC);       // sync window A (whole 1MB window, realm-style)
            msync(map + offB, 1 << 20, MS_SYNC);       // sync window B
            fcntl(fd, F_BARRIERFSYNC);                  // barrier 1
            memcpy(map + offA, databuf, 64);            // selector flip (tiny header write)
            msync(map + offA, 4096, MS_SYNC);           // sync header
            fcntl(fd, F_BARRIERFSYNC);                  // barrier 2
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
        }
        report("REALM-STYLE commit: 2xmsync(1MB)+2x(msync+barrier)", samples, ITERS);
        munmap(map, 4 << 20); close(fd); unlink(path); free(path);
    }

    // ---- Test 12: SQLITE-WAL-STYLE COMMIT — append frames + 1 fsync ----
    {
        char *path = make_file(4 << 20);
        int fd = open(path, O_RDWR);
        off_t pos = 32;
        for (int i = 0; i < WARMUP+ITERS; i++) {
            // append 2 frames (16KB page + 24B header each) like a WAL commit of 2 pages
            pwrite(fd, databuf, 16384+24, pos); pos += 16384+24;
            pwrite(fd, databuf, 16384+24, pos); pos += 16384+24;
            double t0 = now_us();
            fsync(fd);
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
            if (pos > (3 << 20)) pos = 32; // wrap
        }
        report("SQLITE-WAL-STYLE commit: append 2 frames + 1 fsync", samples, ITERS);
        close(fd); unlink(path); free(path);
    }

    // ---- Test 13: MINIMAL REALM-STYLE on Linux-equivalent: 2x fsync only, no msync ----
    {
        char *path = make_file(4 << 20);
        int fd = open(path, O_RDWR);
        char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        size_t offB = 2 << 20;
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map + 16384, databuf, 16384);
            memcpy(map + offB, databuf, 16384);
            double t0 = now_us();
            fsync(fd);                                  // single full-file sync covers all dirty pages
            memcpy(map, databuf, 64);                   // selector flip
            fsync(fd);                                  // second sync for selector
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
        }
        report("MIN-PROTOCOL: 2x fsync only (no msync)", samples, ITERS);
        munmap(map, 4 << 20); close(fd); unlink(path); free(path);
    }

    // ---- Test 14: REALM-STYLE but single combined msync pattern — msync data once, barrier, flip, msync hdr, barrier ----
    {
        char *path = make_file(4 << 20);
        int fd = open(path, O_RDWR);
        char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        size_t offB = 2 << 20;
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map + 16384, databuf, 16384);
            memcpy(map + offB, databuf, 16384);
            double t0 = now_us();
            fsync(fd);                                  // one fsync instead of N msync (flush everything)
            memcpy(map, databuf, 64);
            fcntl(fd, F_BARRIERFSYNC);                  // barrier-only after flip
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
        }
        report("HYBRID: 1 fsync + flip + 1 barrier", samples, ITERS);
        munmap(map, 4 << 20); close(fd); unlink(path); free(path);
    }

    // ---- Test 15: DEFERRED/GROUPED: sync once every 10 commits ----
    {
        char *path = make_file(4 << 20);
        int fd = open(path, O_RDWR);
        char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        size_t offB = 2 << 20;
        int batch = 0;
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map + 16384, databuf, 16384);
            memcpy(map + offB, databuf, 16384);
            memcpy(map, databuf, 64);
            double t0 = now_us();
            if (++batch == 10) {
                fsync(fd);
                batch = 0;
            }
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
        }
        report("GROUPED(x10): amortized sync cost per commit", samples, ITERS);
        munmap(map, 4 << 20); close(fd); unlink(path); free(path);
    }

    printf("\nNote: 'pXX' values are microseconds of the sync portion only (or full commit sync sequence).\n");
    return 0;
}
