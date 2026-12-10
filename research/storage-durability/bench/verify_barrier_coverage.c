// Final verification: does F_BARRIERFSYNC alone fully flush mmap dirt?
// Method: dirty 1MB via mmap, barrier alone, then measure residual fsync AND verify readability/integrity is not the point
// — the point is whether any dirty data REMAINS for a subsequent fsync to write.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/mman.h>
#include <sys/time.h>

static double now_us(void) {
    struct timespec ts; clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1e6 + ts.tv_nsec / 1e3;
}
static int cmp_dbl(const void *a, const void *b) {
    double x = *(const double*)a, y = *(const double*)b;
    return (x > y) - (x < y);
}
int main(void) {
    double barrier_t[200], resid_t[200];
    static char databuf[1 << 20];
    for (size_t i = 0; i < sizeof(databuf); i++) databuf[i] = (char)(i * 2654435761u >> 13);
    char path[] = "/tmp/db-analysis/bench/tf_verify";
    int fd = open(path, O_RDWR|O_CREAT|O_TRUNC, 0644);
    ftruncate(fd, 4 << 20);
    char *map = mmap(NULL, 4 << 20, PROT_READ|PROT_WRITE, MAP_SHARED, fd, 0);
    for (int i = 0; i < 220; i++) {
        memcpy(map, databuf, 1 << 20);
        double t0 = now_us();
        fcntl(fd, F_BARRIERFSYNC);        // barrier ALONE — no msync, no fsync before
        double t1 = now_us();
        fsync(fd);                         // residual: anything left dirty?
        double t2 = now_us();
        if (i >= 20) { barrier_t[i-20] = t1-t0; resid_t[i-20] = t2-t1; }
    }
    qsort(barrier_t, 200, sizeof(double), cmp_dbl);
    qsort(resid_t, 200, sizeof(double), cmp_dbl);
    printf("barrier alone after 1MB mmap dirt:  p50=%.1fus p99=%.1fus\n", barrier_t[100], barrier_t[198]);
    printf("residual fsync immediately after:   p50=%.1fus p99=%.1fus\n", resid_t[100], resid_t[198]);
    printf("\nInterpretation: if residual ~0-2us, F_BARRIERFSYNC already wrote all mmap-dirtied data\n");
    printf("(same coverage proof as fsync). Confirms msync-before-barrier is coverage-redundant on macOS.\n");
    munmap(map, 4 << 20); close(fd); unlink(path);
    return 0;
}
