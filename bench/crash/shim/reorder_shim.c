// reorder_shim.c — write-reordering + failure-injection interposition shim (macOS, DYLD_INSERT_LIBRARIES)
//
// Validates G-001 (PATCH 0002): device-level write reordering tolerance.
// Interposes pwrite/fsync/fcntl(F_BARRIERFSYNC/F_FULLFSYNC) for the target file ONLY.
//
// Model: storage devices may reorder writes within a barrier interval but never across
// barriers. This shim replays that worst case in userspace:
//   - pwrite to target file: captured into memory buffer, NOT written
//   - barrier op (fsync/F_BARRIERFSYNC): flush all buffered writes in REVERSE order
//     (worst-case adversarial reorder), then perform the real barrier
//   - REALM_SHIM_MODE=reverse|random|fail:N|off  (fail:N = fail the Nth barrier with EIO)
//   - REALM_SHIM_FILE substring filter for target path
//
// Correctness theorem being tested: after PATCH 0002, ANY reordering confined within
// barrier intervals must yield a recoverable database (committed-prefix integrity).
//
// Build: cc -dynamiclib -o reorder_shim.dylib reorder_shim.c -arch arm64
// Use:   DYLD_INSERT_LIBRARIES=... REALM_SHIM_FILE=crash.realm REALM_SHIM_MODE=reverse node writer...
#define _GNU_SOURCE
#include <unistd.h>
#include <fcntl.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include <dlfcn.h>
#include <errno.h>
#include <sys/stat.h>

typedef ssize_t (*pwrite_t)(int, const void*, size_t, off_t);
typedef int (*fsync_t)(int);
typedef int (*fcntl_t)(int, int, ...);
static pwrite_t real_pwrite;
static fsync_t real_fsync;
static fcntl_t real_fcntl;

#define MAXBUF 4096
typedef struct { int fd; off_t off; size_t len; void* data; } writeent_t;
static writeent_t pending[MAXBUF];
static int npending = 0;
static int target_fd = -2; // -2 unknown, -1 not-target
static char mode[16] = "reverse";
static long barrier_count = 0;
static long fail_at = -1;

static void shim_init(void) {
    if (!real_pwrite) {
        real_pwrite = (pwrite_t)dlsym(RTLD_NEXT, "pwrite");
        real_fsync = (fsync_t)dlsym(RTLD_NEXT, "fsync");
        real_fcntl = (fcntl_t)dlsym(RTLD_NEXT, "fcntl");
        const char* m = getenv("REALM_SHIM_MODE");
        if (m) strncpy(mode, m, sizeof(mode) - 1);
        if (strncmp(mode, "fail:", 5) == 0) fail_at = atol(mode + 5);
    }
}

// target detection: match fd path against REALM_SHIM_FILE substring via /dev/fd
static int is_target(int fd) {
    const char* want = getenv("REALM_SHIM_FILE");
    if (!want) return 0;
    char path[1024];
    char link[64];
    snprintf(link, sizeof(link), "/dev/fd/%d", fd);
    ssize_t n = readlink(link, path, sizeof(path) - 1);
    if (n <= 0) return 0;
    path[n] = 0;
    return strstr(path, want) != NULL;
}

static void flush_pending_reverse(int fd) {
    for (int i = npending - 1; i >= 0; i--) {
        if (pending[i].fd == fd) {
            real_pwrite(fd, pending[i].data, pending[i].len, pending[i].off);
            free(pending[i].data);
            pending[i].len = 0;
        }
    }
    // compact
    int w = 0;
    for (int i = 0; i < npending; i++) if (pending[i].len) pending[w++] = pending[i];
    npending = w;
}

ssize_t pwrite(int fd, const void* buf, size_t n, off_t off) {
    shim_init();
    if (!is_target(fd) || strncmp(mode, "fail:", 5) == 0 || strcmp(mode, "off") == 0)
        return real_pwrite(fd, buf, n, off);
    if (npending >= MAXBUF) { // overflow safety: flush oldest half in-order then buffer
        for (int i = 0; i < MAXBUF / 2 && npending > 0; i++) {
            real_pwrite(pending[0].fd, pending[0].data, pending[0].len, pending[0].off);
            free(pending[0].data);
            memmove(pending, pending + 1, sizeof(writeent_t) * (--npending));
        }
    }
    void* copy = malloc(n);
    memcpy(copy, buf, n);
    pending[npending].fd = fd;
    pending[npending].off = off;
    pending[npending].len = n;
    pending[npending].data = copy;
    npending++;
    return (ssize_t)n;
}

static int barrier_common(int fd, int (*realop)(int)) {
    shim_init();
    if (!is_target(fd)) return realop(fd);
    barrier_count++;
    if (fail_at >= 0 && barrier_count == fail_at) {
        errno = EIO;
        return -1;
    }
    flush_pending_reverse(fd);
    return realop(fd);
}
static int fsync_wrapper(int fd) { return real_fsync(fd); }
int fsync(int fd) { return barrier_common(fd, fsync_wrapper); }

int fcntl(int fd, int cmd, ...) {
    shim_init();
    void* arg = NULL;
    if (cmd == F_BARRIERFSYNC || cmd == F_FULLFSYNC) {
        __builtin_va_list ap;
        __builtin_va_start(ap, cmd);
        arg = __builtin_va_arg(ap, void*);
        __builtin_va_end(ap);
        if (!is_target(fd)) return real_fcntl(fd, cmd, arg);
        barrier_count++;
        if (fail_at >= 0 && barrier_count == fail_at) { errno = EIO; return -1; }
        flush_pending_reverse(fd);
        return real_fcntl(fd, cmd, arg);
    }
    __builtin_va_list ap;
    __builtin_va_start(ap, cmd);
    arg = __builtin_va_arg(ap, void*);
    __builtin_va_end(ap);
    return real_fcntl(fd, cmd, arg);
}
