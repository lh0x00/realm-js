// count_shim.c — syscall frequency counter (macOS, DYLD_INSERT_LIBRARIES)
// Counts fsync/fcntl(BARRIER/FULL)/msync/pwrite/write per run for files matching REALM_SHIM_FILE.
// Prints report to stderr at process exit. Zero filtering logic otherwise — passthrough.
#include <unistd.h>
#include <fcntl.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include <dlfcn.h>
#include <sys/mman.h>

typedef int (*fsync_t)(int);
typedef int (*fcntl_t)(int, int, ...);
typedef int (*msync_t)(void*, size_t, int);
typedef ssize_t (*pwrite_t)(int, const void*, size_t, off_t);
static fsync_t real_fsync;
static fcntl_t real_fcntl;
static msync_t real_msync;
static pwrite_t real_pwrite;

static long n_fsync = 0, n_barrierfsync = 0, n_fullfsync = 0, n_msync = 0, n_pwrite = 0;
static long msync_bytes = 0, pwrite_bytes = 0;
static int inited = 0;

static void report(void) {
    fprintf(stderr, "\n[count_shim] fsync=%ld F_BARRIERFSYNC=%ld F_FULLFSYNC=%ld msync=%ld(%ldKB) pwrite=%ld(%ldKB)\n",
            n_fsync, n_barrierfsync, n_fullfsync, n_msync, msync_bytes / 1024, n_pwrite, pwrite_bytes / 1024);
}
static void shim_init(void) {
    if (!inited) {
        real_fsync = (fsync_t)dlsym(RTLD_NEXT, "fsync");
        real_fcntl = (fcntl_t)dlsym(RTLD_NEXT, "fcntl");
        real_msync = (msync_t)dlsym(RTLD_NEXT, "msync");
        real_pwrite = (pwrite_t)dlsym(RTLD_NEXT, "pwrite");
        atexit(report);
        inited = 1;
    }
}
static int is_target(int fd) {
    const char* want = getenv("REALM_SHIM_FILE");
    if (!want) return 1; // count everything if unset
    char path[1024], link[64];
    snprintf(link, sizeof(link), "/dev/fd/%d", fd);
    ssize_t n = readlink(link, path, sizeof(path) - 1);
    if (n <= 0) return 0;
    path[n] = 0;
    return strstr(path, want) != NULL;
}
int fsync(int fd) {
    shim_init();
    if (is_target(fd)) n_fsync++;
    return real_fsync(fd);
}
int fcntl(int fd, int cmd, ...) {
    shim_init();
    void* arg = NULL;
    __builtin_va_list ap;
    __builtin_va_start(ap, cmd);
    arg = __builtin_va_arg(ap, void*);
    __builtin_va_end(ap);
    if (is_target(fd)) {
        if (cmd == F_BARRIERFSYNC) n_barrierfsync++;
        else if (cmd == F_FULLFSYNC) n_fullfsync++;
    }
    return real_fcntl(fd, cmd, arg);
}
int msync(void* addr, size_t len, int flags) {
    shim_init();
    n_msync++;
    msync_bytes += (long)len;
    return real_msync(addr, len, flags);
}
ssize_t pwrite(int fd, const void* buf, size_t n, off_t off) {
    shim_init();
    if (is_target(fd)) { n_pwrite++; pwrite_bytes += (long)n; }
    return real_pwrite(fd, buf, n, off);
}
