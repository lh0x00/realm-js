// syncbench2.c — verification experiments: fsync coverage of mmap dirt, barrier scaling
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/mman.h>
#include <sys/time.h>
#include <errno.h>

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
    printf("%-58s p50=%8.1fus p95=%8.1fus p99=%8.1fus mean=%8.1fus\n",
           name, samples[n/2], samples[(int)(n*0.95)], samples[(int)(n*0.99)], sum/n);
}
#define ITERS 200
#define WARMUP 20

int main(void) {
    printf("syncbench2: verification experiments (iters=%d)\n", ITERS);
    double samples[ITERS];
    static char databuf[4 << 20];
    for (size_t i = 0; i < sizeof(databuf); i++) databuf[i] = (char)(i * 2654435761u >> 13);

    // A1: dirty 1MB via mmap, NO msync, measure fsync — does fsync write mmap-dirtied pages?
    {
        char path[] = "/tmp/db-analysis/bench/tf_a1";
        int fd = open(path, O_RDWR|O_CREAT|O_TRUNC, 0644);
        ftruncate(fd, 4 << 20);
        char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map, databuf, 1 << 20);   // dirty 1MB through mmap
            double t0 = now_us();
            fsync(fd);                        // NO msync first
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
        }
        report("A1: mmap-dirty 1MB then fsync only (coverage test)", samples, ITERS);
        munmap(map, 4 << 20); close(fd); unlink(path);
    }

    // A2: same but msync first — then fsync should be ~0 if msync already wrote everything
    {
        char path[] = "/tmp/db-analysis/bench/tf_a2";
        int fd = open(path, O_RDWR|O_CREAT|O_TRUNC, 0644);
        ftruncate(fd, 4 << 20);
        char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        double s2[ITERS];
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map, databuf, 1 << 20);
            double t0 = now_us();
            msync(map, 1 << 20, MS_SYNC);
            double t1 = now_us();
            fsync(fd);
            double t2 = now_us();
            if (i >= WARMUP) { samples[i-WARMUP] = t1 - t0; s2[i-WARMUP] = t2 - t1; }
        }
        report("A2a: mmap-dirty 1MB, msync cost", samples, ITERS);
        report("A2b: subsequent fsync cost (residual work)", s2, ITERS);
        munmap(map, 4 << 20); close(fd); unlink(path);
    }

    // B: F_BARRIERFSYNC cost scaling with dirty bytes (16KB vs 1MB vs 4MB)
    for (int sz = 16*1024; sz <= (4<<20); sz *= 16) {
        char path[] = "/tmp/db-analysis/bench/tf_b";
        int fd = open(path, O_RDWR|O_CREAT|O_TRUNC, 0644);
        ftruncate(fd, 4 << 20);
        char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        char label[128];
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map, databuf, sz);
            msync(map, (sz+16383)/16384*16384, MS_SYNC);  // push data first
            double t0 = now_us();
            fcntl(fd, F_BARRIERFSYNC);                     // then barrier — is it cheap if data already out?
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
        }
        snprintf(label, sizeof(label), "B: barrier AFTER msync of %dKB dirty", sz/1024);
        report(label, samples, ITERS);
        munmap(map, 4 << 20); close(fd); unlink(path);
    }

    // C: barrier WITHOUT prior msync — barrier includes fsync component per XNU comment
    for (int sz = 16*1024; sz <= (1<<20); sz *= 64) {
        char path[] = "/tmp/db-analysis/bench/tf_c";
        int fd = open(path, O_RDWR|O_CREAT|O_TRUNC, 0644);
        ftruncate(fd, 4 << 20);
        char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        char label[128];
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map, databuf, sz);
            double t0 = now_us();
            fcntl(fd, F_BARRIERFSYNC);   // does barrier alone push mmap-dirtied pages?
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
        }
        snprintf(label, sizeof(label), "C: barrier ALONE after %dKB mmap dirt", sz/1024);
        report(label, samples, ITERS);
        munmap(map, 4 << 20); close(fd); unlink(path);
    }

    // D: does barrier truly flush? verify by measuring second barrier after first — should be ~0
    {
        char path[] = "/tmp/db-analysis/bench/tf_d";
        int fd = open(path, O_RDWR|O_CREAT|O_TRUNC, 0644);
        ftruncate(fd, 4 << 20);
        char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        double s2[ITERS];
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map, databuf, 1 << 20);
            double t0 = now_us();
            fcntl(fd, F_BARRIERFSYNC);
            double t1 = now_us();
            fcntl(fd, F_BARRIERFSYNC);   // immediately again — no new dirt
            double t2 = now_us();
            if (i >= WARMUP) { samples[i-WARMUP] = t1 - t0; s2[i-WARMUP] = t2 - t1; }
        }
        report("D1: first barrier after 1MB dirt", samples, ITERS);
        report("D2: second barrier immediately (no new dirt)", s2, ITERS);
        munmap(map, 4 << 20); close(fd); unlink(path);
    }

    // E: tiny commit simulation — realistic small transaction (1 window, 1-2 pages) realm-style vs minimal
    {
        char path[] = "/tmp/db-analysis/bench/tf_e";
        int fd = open(path, O_RDWR|O_CREAT|O_TRUNC, 0644);
        ftruncate(fd, 1 << 20);
        char *map = mmap(NULL, 1 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        // realm style small: dirty 16KB in window, msync window(1MB), barrier, flip 64B, msync page, barrier
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map + 16384, databuf, 16384);
            double t0 = now_us();
            msync(map, 1 << 20, MS_SYNC);
            fcntl(fd, F_BARRIERFSYNC);
            memcpy(map, databuf, 64);
            msync(map, 16384, MS_SYNC);
            fcntl(fd, F_BARRIERFSYNC);
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
        }
        report("E1: REALM-STYLE small commit (1 window)", samples, ITERS);
        // minimal correct: dirty, fsync, flip, barrier
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map + 16384, databuf, 16384);
            double t0 = now_us();
            fsync(fd);
            fcntl(fd, F_BARRIERFSYNC);
            memcpy(map, databuf, 64);
            fsync(fd);
            fcntl(fd, F_BARRIERFSYNC);
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
        }
        report("E2: min-protocol w/ explicit barriers", samples, ITERS);
        // relaxed: flip included in same dirt, single sync round
        for (int i = 0; i < WARMUP+ITERS; i++) {
            memcpy(map + 16384, databuf, 16384);
            double t0 = now_us();
            fsync(fd);
            memcpy(map, databuf, 64);
            fsync(fd);
            if (i >= WARMUP) samples[i-WARMUP] = now_us() - t0;
        }
        report("E3: 2x plain fsync (no barrier — unsafe ordering ref)", samples, ITERS);
        munmap(map, 1 << 20); close(fd); unlink(path);
    }

    // F: pwrite vs mmap dirty cost comparison (CPU-side write cost, no sync)
    {
        char path[] = "/tmp/db-analysis/bench/tf_f";
        int fd = open(path, O_RDWR|O_CREAT|O_TRUNC, 0644);
        ftruncate(fd, 4 << 20);
        char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
        // warm the mapping
        memcpy(map, databuf, 4 << 20); msync(map, 4 << 20, MS_SYNC);
        for (int i = 0; i < ITERS; i++) {
            double t0 = now_us();
            memcpy(map + (i % 100) * 16384, databuf, 16384);
            samples[i] = now_us() - t0;
        }
        report("F1: memcpy 16KB into warm mmap (write cost)", samples, ITERS);
        for (int i = 0; i < ITERS; i++) {
            double t0 = now_us();
            pwrite(fd, databuf, 16384, (i % 100) * 16384);
            samples[i] = now_us() - t0;
        }
        report("F2: pwrite 16KB (write cost)", samples, ITERS);
        munmap(map, 4 << 20); close(fd); unlink(path);
    }

    return 0;
}
