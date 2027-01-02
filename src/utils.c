/*
 * txiki.js
 *
 * Copyright (c) 2019-present Saúl Ibarra Corretgé <s@saghul.net>
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
 * THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */

#include "utils.h"

#include "hash.h"
#include "mem.h"
#include "private.h"
#include "tjs.h"

#include <errno.h>
#include <mbedtls/entropy.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifndef _WIN32
#include <poll.h>
#include <unistd.h>
#endif


int tjs__entropy_uv(void *ctx, unsigned char *output, size_t len) {
    (void) ctx;
    int r = uv_random(NULL, NULL, output, len, 0, NULL);
    return r == 0 ? 0 : MBEDTLS_ERR_ENTROPY_SOURCE_FAILED;
}

void tjs_assert(const struct AssertionInfo info) {
    fprintf(stderr,
            "%s:%s%s Assertion `%s' failed.\n",
            info.file_line,
            info.function,
            *info.function ? ":" : "",
            info.message);
    fflush(stderr);
    abort();
}

uv_loop_t *tjs_get_loop(JSContext *ctx) {
    TJSRuntime *qrt = JS_GetContextOpaque(ctx);
    CHECK_NOT_NULL(qrt);

    return TJS_GetLoop(qrt);
}

int tjs_to_port(JSContext *ctx, JSValue val, uint16_t *port) {
    double d;

    if (JS_ToFloat64(ctx, &d, val)) {
        return -1;
    }

    /* Negated, so that NaN is refused too. */
    if (!(d >= 0 && d <= UINT16_MAX) || d != (uint16_t) d) {
        JS_ThrowTypeError(ctx, "port must be an integer between 0 and 65535");
        return -1;
    }

    *port = (uint16_t) d;

    return 0;
}

/* For paths, host names and other strings that C reads up to the first null byte. With one in
 * the middle, C would use another name than the one the program has checked. */
const char *tjs_to_cstring_without_nul(JSContext *ctx, JSValue val, const char *what) {
    size_t len;
    const char *str = JS_ToCStringLen(ctx, &len, val);

    if (str && strlen(str) != len) {
        JS_FreeCString(ctx, str);
        JS_ThrowTypeError(ctx, "%s must be a string without null bytes", what);
        return NULL;
    }

    return str;
}

int tjs_obj2addr(JSContext *ctx, JSValue obj, struct sockaddr_storage *ss) {
    JSValue js_ip;
    JSValue js_port;
    const char *ip;
    uint16_t port = 0;
    int r = 0;
    int ret = 0;

    js_ip = JS_GetPropertyStr(ctx, obj, "ip");
    ip = tjs_to_cstring_without_nul(ctx, js_ip, "ip");
    JS_FreeValue(ctx, js_ip);
    if (!ip) {
        return -1;
    }

    js_port = JS_GetPropertyStr(ctx, obj, "port");
    if (!JS_IsUndefined(js_port)) {
        r = tjs_to_port(ctx, js_port, &port);
    }
    JS_FreeValue(ctx, js_port);
    if (r != 0) {
        ret = -1;
        goto end;
    }

    memset(ss, 0, sizeof(*ss));

    if (uv_inet_pton(AF_INET, ip, &((struct sockaddr_in *) ss)->sin_addr) == 0) {
        ss->ss_family = AF_INET;
        ((struct sockaddr_in *) ss)->sin_port = htons(port);
    } else if (uv_inet_pton(AF_INET6, ip, &((struct sockaddr_in6 *) ss)->sin6_addr) == 0) {
        struct sockaddr_in6 zoned;

        /* uv_inet_pton() ignores the network interface of eg, "fe80::1%eth0". This can't replace it, as it
         * cuts off what is too long for an address. */
        uv_ip6_addr(ip, port, &zoned);

        ss->ss_family = AF_INET6;
        ((struct sockaddr_in6 *) ss)->sin6_port = htons(port);
        ((struct sockaddr_in6 *) ss)->sin6_scope_id = zoned.sin6_scope_id;
    } else {
        tjs_throw_errno(ctx, UV_EAFNOSUPPORT);
        ret = -1;
    }

end:
    JS_FreeCString(ctx, ip);
    return ret;
}

void tjs_addr2obj(JSContext *ctx, JSValue obj, const struct sockaddr *sa, bool skip_port) {
    char buf[INET6_ADDRSTRLEN + 1 + UV_IF_NAMESIZE];

    switch (sa->sa_family) {
        case AF_INET: {
            struct sockaddr_in *addr4 = (struct sockaddr_in *) sa;
            uv_ip4_name(addr4, buf, sizeof(buf));

            JS_DefinePropertyValueStr(ctx, obj, "family", JS_NewInt32(ctx, 4), JS_PROP_C_W_E);
            JS_DefinePropertyValueStr(ctx, obj, "ip", JS_NewString(ctx, buf), JS_PROP_C_W_E);
            if (!skip_port) {
                JS_DefinePropertyValueStr(ctx, obj, "port", JS_NewInt32(ctx, ntohs(addr4->sin_port)), JS_PROP_C_W_E);
            }

            break;
        }

        case AF_INET6: {
            struct sockaddr_in6 *addr6 = (struct sockaddr_in6 *) sa;
            uv_ip6_name(addr6, buf, sizeof(buf));

            /* Without its network interface, nobody can connect to a link-local address. As in Node.js,
             * the result of a lookup doesn't have it. */
            if (!skip_port && IN6_IS_ADDR_LINKLOCAL(&addr6->sin6_addr) && addr6->sin6_scope_id != 0) {
                size_t len = strlen(buf);
                size_t zone_size = sizeof(buf) - len - 1;
                if (uv_if_indextoiid(addr6->sin6_scope_id, buf + len + 1, &zone_size) == 0) {
                    buf[len] = '%';
                }
            }

            JS_DefinePropertyValueStr(ctx, obj, "family", JS_NewInt32(ctx, 6), JS_PROP_C_W_E);
            JS_DefinePropertyValueStr(ctx, obj, "ip", JS_NewString(ctx, buf), JS_PROP_C_W_E);
            if (!skip_port) {
                JS_DefinePropertyValueStr(ctx, obj, "port", JS_NewInt32(ctx, ntohs(addr6->sin6_port)), JS_PROP_C_W_E);
            }
            JS_DefinePropertyValueStr(ctx,
                                      obj,
                                      "flowInfo",
                                      JS_NewInt32(ctx, ntohl(addr6->sin6_flowinfo)),
                                      JS_PROP_C_W_E);
            JS_DefinePropertyValueStr(ctx, obj, "scopeId", JS_NewInt32(ctx, addr6->sin6_scope_id), JS_PROP_C_W_E);

            break;
        }
    }
}

/* Writes all of the data to stdout or stderr. fwrite() gives up when a non-blocking pipe is full, and
 * the pipe is non-blocking once neko.stdout has been used, or if we were started with such a pipe. */
void tjs__print(FILE *f, const char *data, size_t len) {
#ifdef _WIN32
    fwrite(data, 1, len, f);
    fflush(f);
#else
    int fd = fileno(f);
    while (len > 0) {
        ssize_t r = write(fd, data, len);
        if (r >= 0) {
            data += r;
            len -= r;
        } else if (errno == EAGAIN || errno == EWOULDBLOCK) {
            struct pollfd pfd = { .fd = fd, .events = POLLOUT };
            poll(&pfd, 1, -1);
        } else if (errno != EINTR) {
            break;
        }
    }
#endif
}

void tjs__eprintf(const char *fmt, ...) {
    va_list ap;

    va_start(ap, fmt);
    int len = vsnprintf(NULL, 0, fmt, ap);
    va_end(ap);
    if (len < 0) {
        return; /* longer than INT_MAX */
    }

    char *buf = tjs__malloc(len + 1);
    CHECK_NOT_NULL(buf);

    va_start(ap, fmt);
    vsnprintf(buf, len + 1, fmt, ap);
    va_end(ap);

    tjs__print(stderr, buf, len);
    tjs__free(buf);
}

static void tjs_dump_obj(JSContext *ctx, JSValue val) {
    const char *str = JS_ToCString(ctx, val);
    if (str) {
        tjs__eprintf("%s\n", str);
        JS_FreeCString(ctx, str);
    } else {
        tjs__eprintf("[exception]\n");
    }
}

int tjs_iterate(JSContext *ctx, JSValue iterable, JSValue method, TJSIterateFn fn, void *arg) {
    JSValue iter = JS_Call(ctx, method, iterable, 0, NULL);
    if (JS_IsException(iter)) {
        return -1;
    }
    if (!JS_IsObject(iter)) {
        JS_FreeValue(ctx, iter);
        JS_ThrowTypeError(ctx, "Result of the Symbol.iterator method is not an object");
        return -1;
    }

    int ret = -1;
    JSValue next = JS_GetPropertyStr(ctx, iter, "next");
    if (JS_IsException(next)) {
        goto end;
    }

    for (;;) {
        JSValue result = JS_Call(ctx, next, iter, 0, NULL);
        if (JS_IsException(result)) {
            goto end;
        }
        if (!JS_IsObject(result)) {
            JS_FreeValue(ctx, result);
            JS_ThrowTypeError(ctx, "Iterator result is not an object");
            goto end;
        }

        JSValue done_val = JS_GetPropertyStr(ctx, result, "done");
        int done = JS_ToBool(ctx, done_val);
        JS_FreeValue(ctx, done_val);
        if (done) {
            JS_FreeValue(ctx, result);
            ret = done < 0 ? -1 : 0;
            goto end;
        }

        JSValue item = JS_GetPropertyStr(ctx, result, "value");
        JS_FreeValue(ctx, result);
        if (JS_IsException(item)) {
            goto end;
        }

        int r = fn(ctx, item, arg);
        JS_FreeValue(ctx, item);
        if (r < 0) {
            break;
        }
    }

    /* The iterator can clean up, but what it throws now doesn't replace the exception of fn. */
    JSValue exc = JS_GetException(ctx);
    JSValue return_func = JS_GetPropertyStr(ctx, iter, "return");
    if (JS_IsFunction(ctx, return_func)) {
        JS_FreeValue(ctx, JS_Call(ctx, return_func, iter, 0, NULL));
    }
    JS_FreeValue(ctx, return_func);
    JS_Throw(ctx, exc);

end:
    JS_FreeValue(ctx, next);
    JS_FreeValue(ctx, iter);
    return ret;
}

void tjs_dump_error(JSContext *ctx) {
    JSValue exception_val = JS_GetException(ctx);
    tjs_dump_error1(ctx, exception_val);
    JS_FreeValue(ctx, exception_val);
}

static void tjs_dump_error_chain(JSContext *ctx, JSValue exception_val, int depth) {
    if (depth > 10) {
        tjs__eprintf("Caused by: <error chain too deep>\n");
        return;
    }
    if (depth > 0) {
        tjs__eprintf("Caused by: ");
    }
    int is_error = JS_IsError(exception_val);
    tjs_dump_obj(ctx, exception_val);
    if (is_error) {
        JSValue stack = JS_GetPropertyStr(ctx, exception_val, "stack");
        if (!JS_IsUndefined(stack)) {
            tjs_dump_obj(ctx, stack);
        }
        JS_FreeValue(ctx, stack);

        JSValue cause = JS_GetPropertyStr(ctx, exception_val, "cause");
        if (!JS_IsUndefined(cause)) {
            tjs_dump_error_chain(ctx, cause, depth + 1);
        }
        JS_FreeValue(ctx, cause);
    }
}

void tjs_dump_error1(JSContext *ctx, JSValue exception_val) {
    tjs_dump_error_chain(ctx, exception_val, 0);
}

void tjs_call_handler(JSContext *ctx, JSValue func, int argc, JSValue *argv) {
    JSValue ret, func1;
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    if (!tjs__can_run_callback(qrt)) {
        return;
    }
    qrt->callback_depth++;
    /* 'func' might be destroyed when calling itself (if it frees the
       handler), so must take extra care */
    func1 = JS_DupValue(ctx, func);
    ret = JS_Call(ctx, func1, JS_UNDEFINED, argc, argv);
    JS_FreeValue(ctx, func1);
    if (JS_IsException(ret)) {
        tjs__handle_uncaught(ctx);
    }
    JS_FreeValue(ctx, ret);
    qrt->callback_depth--;
    tjs__drain_microtasks(ctx);
    tjs__check_rejections(ctx);
}

JSValue TJS_InitPromise(JSContext *ctx, TJSPromise *p) {
    p->p = JS_NewPromiseCapability(ctx, p->rfuncs);
    if (JS_IsException(p->p)) {
        return JS_EXCEPTION;
    }
    return JS_DupValue(ctx, p->p);
}

void TJS_ClearPromise(JSContext *ctx, TJSPromise *p) {
    p->p = JS_UNDEFINED;
    p->rfuncs[0] = JS_UNDEFINED;
    p->rfuncs[1] = JS_UNDEFINED;
}

void TJS_SettlePromise(JSContext *ctx, TJSPromise *p, bool is_reject, JSValue arg) {
    /* Resolving with an object looks up its `then`, which can be a getter. */
    if (tjs__can_run_callback(TJS_GetRuntime(ctx))) {
        JSValue ret = JS_Call(ctx, p->rfuncs[is_reject], JS_UNDEFINED, 1, &arg);
        JS_FreeValue(ctx, ret); /* XXX: what to do if exception ? */
    }
    JS_FreeValue(ctx, arg);
    JS_FreeValue(ctx, p->rfuncs[0]);
    JS_FreeValue(ctx, p->rfuncs[1]);
    JS_FreeValue(ctx, p->p);
    TJS_ClearPromise(ctx, p);
}

static void *tjs__buf_realloc(JSRuntime *rt, void *opaque, void *ptr, size_t size) {
    return js_realloc_rt(rt, ptr, size);
}

JSValue TJS_NewUint8Array(JSContext *ctx, uint8_t *data, size_t size) {
    return JS_NewUint8Array(ctx, data, size, tjs__buf_realloc, NULL, false);
}

void tjs_buf_ref_init(TJSBufferRef *ref) {
    ref->abuf = JS_UNDEFINED;
    ref->data = NULL;
    ref->size = 0;
    ref->counted = false;
}

/* An ArrayBuffer stays immutable while any native request uses it, so that JS can't
 * detach it. Overlapping requests on one buffer share a pin count, and only the last
 * release clears the flag. The buffer of a WebAssembly.Memory stays mutable: JS can't
 * detach it anyway, and can change it, as the module does. When it is detached because
 * the memory grows, see tjs__buf_on_unpin.
 *
 * An entry exists only while its count is > 0, and every counted ref holds a strong
 * reference to the ArrayBuffer, so the object (and the pointer used as the key) can't
 * be freed or reused while its entry exists. All gets and releases run on the runtime's
 * loop thread (threadpool requests release in their after-work callbacks), so the table
 * needs no locking. */
struct TJSBufPin {
    void *abuf;
    uint32_t count;
    /* See tjs__buf_on_unpin. NULL if not set. */
    void (*on_unpin)(JSRuntime *rt, void *opaque);
    void *opaque;
    UT_hash_handle hh;
};

/* The JS engine is gone, so on_unpin can't be called any more. What it would free leaks. */
void tjs__free_buf_pins(TJSRuntime *qrt) {
    TJSBufPin *pin, *tmp;
    HASH_ITER(hh, qrt->buf_pins, pin, tmp) {
        HASH_DEL(qrt->buf_pins, pin);
        tjs__free(pin);
    }
}

int tjs_buf_ref_get(JSContext *ctx, JSValueConst obj, TJSBufferRef *ref) {
    tjs_buf_ref_init(ref);

    uint8_t *data = JS_GetUint8Array(ctx, &ref->size, obj);
    if (!data) {
        return -1;
    }

    ref->abuf = JS_GetTypedArrayBuffer(ctx, obj, NULL, NULL, NULL);
    if (JS_IsException(ref->abuf)) {
        ref->abuf = JS_UNDEFINED;
        ref->size = 0;
        return -1;
    }

    ref->data = data;

    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    void *key = JS_VALUE_GET_PTR(ref->abuf);
    TJSBufPin *pin = NULL;
    HASH_FIND_PTR(qrt->buf_pins, &key, pin);
    if (pin) {
        CHECK_LT(pin->count, UINT32_MAX);
        pin->count++;
        ref->counted = true;
    } else if (JS_IsImmutableArrayBuffer(ref->abuf) != 1) {
        pin = tjs__malloc(sizeof(*pin));
        if (!pin) {
            JS_FreeValue(ctx, ref->abuf);
            tjs_buf_ref_init(ref);
            JS_ThrowOutOfMemory(ctx);
            return -1;
        }
        pin->abuf = key;
        pin->count = 1;
        pin->on_unpin = NULL;
        HASH_ADD_PTR(qrt->buf_pins, abuf, pin);
        if (JS_IsUndetachableArrayBuffer(ref->abuf) != 1) {
            JS_SetImmutableArrayBuffer(ref->abuf, true);
        }
        ref->counted = true;
    }
    /* Otherwise the buffer is immutable for good (transferToImmutable()) and
     * stays that way. */

    return 0;
}

/* Has to be called before JS_DetachArrayBuffer for a buffer that JS transfers. That ignores
 * both flags and gives the data up, which a native request can still use. The buffer of a
 * WebAssembly.Memory isn't immutable then, but JS must never detach it. */
bool tjs__check_buf_transfer(JSContext *ctx, JSValueConst abuf) {
    if (JS_IsImmutableArrayBuffer(abuf) == 1) {
        JS_ThrowDOMException(ctx, "DataCloneError", "Cannot transfer an immutable ArrayBuffer");
        return false;
    }
    if (JS_IsUndetachableArrayBuffer(abuf) == 1) {
        JS_ThrowDOMException(ctx, "DataCloneError", "Cannot transfer the buffer of a WebAssembly.Memory");
        return false;
    }
    return true;
}

/* For a buffer that is about to be detached although requests still use its data, which the
 * caller keeps alive until `func` is called. Returns false if none does. */
bool tjs__buf_on_unpin(JSContext *ctx, JSValueConst abuf, void (*func)(JSRuntime *rt, void *opaque), void *opaque) {
    void *key = JS_VALUE_GET_PTR(abuf);
    TJSBufPin *pin = NULL;
    HASH_FIND_PTR(TJS_GetRuntime(ctx)->buf_pins, &key, pin);
    if (!pin) {
        return false;
    }
    CHECK_NULL(pin->on_unpin);
    pin->on_unpin = func;
    pin->opaque = opaque;
    return true;
}

void tjs_buf_ref_release(JSContext *ctx, TJSBufferRef *ref) {
    if (JS_IsUndefined(ref->abuf)) {
        return;
    }
    if (ref->counted) {
        TJSRuntime *qrt = TJS_GetRuntime(ctx);
        void *key = JS_VALUE_GET_PTR(ref->abuf);
        TJSBufPin *pin = NULL;
        HASH_FIND_PTR(qrt->buf_pins, &key, pin);
        CHECK_NOT_NULL(pin);
        CHECK_GT(pin->count, 0);
        if (--pin->count == 0) {
            HASH_DEL(qrt->buf_pins, pin);
            if (pin->on_unpin) {
                pin->on_unpin(JS_GetRuntime(ctx), pin->opaque);
            }
            tjs__free(pin);
            /* Before dropping our reference, which may finalize the buffer. */
            JS_SetImmutableArrayBuffer(ref->abuf, false);
        }
        ref->counted = false;
    }
    JS_FreeValue(ctx, ref->abuf);
    ref->abuf = JS_UNDEFINED;
    ref->data = NULL;
    ref->size = 0;
}

const char *tjs_signal_map[] = {
#ifdef SIGHUP
    [SIGHUP] = "SIGHUP",
#endif
#ifdef SIGINT
    [SIGINT] = "SIGINT",
#endif
#ifdef SIGQUIT
    [SIGQUIT] = "SIGQUIT",
#endif
#ifdef SIGILL
    [SIGILL] = "SIGILL",
#endif
#ifdef SIGTRAP
    [SIGTRAP] = "SIGTRAP",
#endif
#ifdef SIGABRT
    [SIGABRT] = "SIGABRT",
#endif
#ifdef SIGBUS
    [SIGBUS] = "SIGBUS",
#endif
#ifdef SIGFPE
    [SIGFPE] = "SIGFPE",
#endif
#ifdef SIGKILL
    [SIGKILL] = "SIGKILL",
#endif
#ifdef SIGUSR1
    [SIGUSR1] = "SIGUSR1",
#endif
#ifdef SIGSEGV
    [SIGSEGV] = "SIGSEGV",
#endif
#ifdef SIGUSR2
    [SIGUSR2] = "SIGUSR2",
#endif
#ifdef SIGPIPE
    [SIGPIPE] = "SIGPIPE",
#endif
#ifdef SIGALRM
    [SIGALRM] = "SIGALRM",
#endif
#ifdef SIGTERM
    [SIGTERM] = "SIGTERM",
#endif
#ifdef SIGSTKFLT
    [SIGSTKFLT] = "SIGSTKFLT",
#endif
#ifdef SIGCHLD
    [SIGCHLD] = "SIGCHLD",
#endif
#ifdef SIGCONT
    [SIGCONT] = "SIGCONT",
#endif
#ifdef SIGSTOP
    [SIGSTOP] = "SIGSTOP",
#endif
#ifdef SIGTSTP
    [SIGTSTP] = "SIGTSTP",
#endif
#ifdef SIGBREAK
    [SIGBREAK] = "SIGBREAK",
#endif
#ifdef SIGTTIN
    [SIGTTIN] = "SIGTTIN",
#endif
#ifdef SIGTTOU
    [SIGTTOU] = "SIGTTOU",
#endif
#ifdef SIGURG
    [SIGURG] = "SIGURG",
#endif
#ifdef SIGXCPU
    [SIGXCPU] = "SIGXCPU",
#endif
#ifdef SIGXFSZ
    [SIGXFSZ] = "SIGXFSZ",
#endif
#ifdef SIGVTALRM
    [SIGVTALRM] = "SIGVTALRM",
#endif
#ifdef SIGPROF
    [SIGPROF] = "SIGPROF",
#endif
#ifdef SIGWINCH
    [SIGWINCH] = "SIGWINCH",
#endif
#ifdef SIGPOLL
    [SIGPOLL] = "SIGPOLL",
#endif
#ifdef SIGLOST
    [SIGLOST] = "SIGLOST",
#endif
#ifdef SIGPWR
    [SIGPWR] = "SIGPWR",
#endif
#ifdef SIGINFO
    [SIGINFO] = "SIGINFO",
#endif
#ifdef SIGSYS
    [SIGSYS] = "SIGSYS",
#endif
};

size_t tjs_signal_map_count = ARRAY_SIZE(tjs_signal_map);

const char *tjs_getsig(int sig) {
    if (sig < 0 || sig >= tjs_signal_map_count || !tjs_signal_map[sig]) {
        return NULL;
    }

    return tjs_signal_map[sig];
}

int tjs_getsignum(const char *sig_str) {
    for (int i = 0; i < tjs_signal_map_count; i++) {
        const char *s = tjs_signal_map[i];
        if (s && strcmp(sig_str, s) == 0) {
            return i;
        }
    }

    return -1;
}

void tjs__pstrcpy(char *buf, int buf_size, const char *str) {
    int c;
    char *q = buf;

    if (buf_size <= 0) {
        return;
    }

    for (;;) {
        c = *str++;
        if (c == 0 || q >= buf + buf_size - 1) {
            break;
        }
        *q++ = c;
    }
    *q = '\0';
}

char *tjs__pstrcat(char *buf, int buf_size, const char *s) {
    int len;
    len = strlen(buf);
    if (len < buf_size) {
        tjs__pstrcpy(buf + len, buf_size - len, s);
    }
    return buf;
}
