/*
 * With LD_PRELOAD, a program sees its monotonic clock run ten times as fast, so that a test can
 * reach time limits that are longer than it may take itself. A wait of the event loop still takes
 * as long as it says, so the program needs something that wakes it up often, eg, an interval.
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <time.h>

#define SPEED 10
#define NSEC_PER_SEC 1000000000LL

int clock_gettime(clockid_t id, struct timespec *ts) {
    static int (*next)(clockid_t, struct timespec *);

    if (!next) {
        next = (int (*)(clockid_t, struct timespec *)) dlsym(RTLD_NEXT, "clock_gettime");
    }

    int r = next(id, ts);

    if (r == 0 && (id == CLOCK_MONOTONIC || id == CLOCK_MONOTONIC_COARSE)) {
        long long nsec = ts->tv_nsec * (long long) SPEED;

        ts->tv_sec = ts->tv_sec * SPEED + nsec / NSEC_PER_SEC;
        ts->tv_nsec = nsec % NSEC_PER_SEC;
    }

    return r;
}
