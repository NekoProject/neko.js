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

#include "mem.h"
#include "private.h"
#include "tjs.h"

#include <assert.h>
#include <fcntl.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <io.h>
#include <windows.h>
#else
#include <sys/resource.h>
#endif

#ifdef NDEBUG
#define TJS__DEFAULT_STACK_SIZE (1024 * 1024)
#else
#define TJS__DEFAULT_STACK_SIZE (2 * 1024 * 1024)
#endif

/* JS malloc functions */

static void *tjs__mf_calloc(void *opaque, size_t count, size_t size) {
    (void) opaque;
    return tjs__calloc(count, size);
}

static void *tjs__mf_malloc(void *opaque, size_t size) {
    (void) opaque;
    return tjs__malloc(size);
}

static void tjs__mf_free(void *opaque, void *ptr) {
    (void) opaque;
    tjs__free(ptr);
}

static void *tjs__mf_realloc(void *opaque, void *ptr, size_t size) {
    (void) opaque;
    return tjs__realloc(ptr, size);
}

#ifdef TJS_HAVE_WASM
/* WAMR allocator wrappers — WAMR uses unsigned int, not size_t. */

static void *tjs__wamr_malloc(unsigned int size) {
    return tjs__malloc(size);
}

static void *tjs__wamr_realloc(void *ptr, unsigned int size) {
    return tjs__realloc(ptr, size);
}
#endif

static const JSMallocFunctions tjs_mf = {
    .js_calloc = tjs__mf_calloc,
    .js_malloc = tjs__mf_malloc,
    .js_free = tjs__mf_free,
    .js_realloc = tjs__mf_realloc,
    .js_malloc_usable_size = tjs__malloc_usable_size,
};

/* SharedArrayBuffer functions */

typedef struct {
    /* 64-bit so that buf is 8-byte aligned, as required by 8-byte typed arrays. */
    _Atomic(int64_t) ref_count;
    uint8_t buf[0];
} TJSSABHeader;

void *tjs__sab_alloc(void *opaque, size_t size) {
    TJSSABHeader *sab = tjs__malloc(sizeof(*sab) + size);
    if (!sab) {
        return NULL;
    }
    atomic_init(&sab->ref_count, 1);
    return sab->buf;
}

void tjs__sab_free(void *opaque, void *ptr) {
    TJSSABHeader *sab = (TJSSABHeader *) ((uint8_t *) ptr - sizeof(TJSSABHeader));
    int64_t ref_count = atomic_fetch_sub(&sab->ref_count, 1) - 1;
    assert(ref_count >= 0);
    if (ref_count == 0) {
        tjs__free(sab);
    }
}

void tjs__sab_dup(void *opaque, void *ptr) {
    TJSSABHeader *sab = (TJSSABHeader *) ((uint8_t *) ptr - sizeof(TJSSABHeader));
    atomic_fetch_add(&sab->ref_count, 1);
}

/* Release the refs that JS_WriteObject2 took on the SABs, and their list. */
void tjs__sab_tab_free(JSContext *ctx, JSSABTab *sab_tab) {
    for (size_t i = 0; i < sab_tab->len; i++) {
        tjs__sab_free(NULL, sab_tab->tab[i]);
    }
    js_free(ctx, sab_tab->tab);
}

static const JSSharedArrayBufferFunctions tjs_sf = {
    .sab_alloc = tjs__sab_alloc,
    .sab_dup = tjs__sab_dup,
    .sab_free = tjs__sab_free,
    .sab_opaque = NULL,
};

/* core */
extern const uint8_t tjs__core[];
extern const uint32_t tjs__core_size;
extern const uint8_t tjs__polyfills[];
extern const uint32_t tjs__polyfills_size;
extern const uint8_t tjs__run_main[];
extern const uint32_t tjs__run_main_size;


static int tjs__argc = 0;
static char **tjs__argv = NULL;


static JSValue tjs__set_cookie_jar_path(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    CHECK_EQ(qrt->lws.cookie_jar_path, NULL);

    const char *path = JS_ToCString(ctx, argv[0]);
    if (!path) {
        return JS_EXCEPTION;
    }

    qrt->lws.cookie_jar_path = js_strdup(ctx, path);
    JS_FreeCString(ctx, path);

    return JS_UNDEFINED;
}

static JSValue tjs__set_ca_bundle_path(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    CHECK_EQ(qrt->lws.ca_bundle_path, NULL);

    const char *path = JS_ToCString(ctx, argv[0]);
    if (!path) {
        return JS_EXCEPTION;
    }

    qrt->lws.ca_bundle_path = js_strdup(ctx, path);
    JS_FreeCString(ctx, path);

    return JS_UNDEFINED;
}

/* NULL-terminated string arrays. */
static char **tjs__strv_from_js(JSContext *ctx, JSValue array) {
    int64_t len;
    if (JS_GetLength(ctx, array, &len) < 0) {
        return NULL;
    }

    char **strv = js_mallocz(ctx, (len + 1) * sizeof(char *));
    CHECK_NOT_NULL(strv);

    for (int64_t i = 0; i < len; i++) {
        JSValue item = JS_GetPropertyInt64(ctx, array, i);
        const char *str = JS_ToCString(ctx, item);
        JS_FreeValue(ctx, item);
        CHECK_NOT_NULL(str);
        strv[i] = js_strdup(ctx, str);
        JS_FreeCString(ctx, str);
        CHECK_NOT_NULL(strv[i]);
    }

    return strv;
}

char **tjs__strv_dup(JSContext *ctx, char **strv) {
    size_t count = 0;
    while (strv[count]) {
        count++;
    }

    char **copy = js_mallocz(ctx, (count + 1) * sizeof(char *));
    CHECK_NOT_NULL(copy);

    for (size_t i = 0; i < count; i++) {
        copy[i] = js_strdup(ctx, strv[i]);
        CHECK_NOT_NULL(copy[i]);
    }

    return copy;
}

void tjs__strv_free(JSContext *ctx, char **strv) {
    if (!strv) {
        return;
    }

    for (char **p = strv; *p; p++) {
        js_free(ctx, *p);
    }
    js_free(ctx, strv);
}

static JSValue tjs__set_extra_ca_certs(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    CHECK_EQ(qrt->lws.extra_ca_certs, NULL);

    qrt->lws.extra_ca_certs = tjs__strv_from_js(ctx, argv[0]);

    return qrt->lws.extra_ca_certs ? JS_UNDEFINED : JS_EXCEPTION;
}

static JSValue tjs__set_use_system_ca(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    qrt->lws.use_system_ca = true;

    return JS_UNDEFINED;
}

static JSValue tjs__set_preloads(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    CHECK_EQ(qrt->preloads, NULL);

    qrt->preloads = tjs__strv_from_js(ctx, argv[0]);

    return qrt->preloads ? JS_UNDEFINED : JS_EXCEPTION;
}

static JSValue tjs__set_initial_import_map(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    CHECK_EQ(qrt->import_map, NULL);

    qrt->import_map = tjs__strv_from_js(ctx, argv[0]);

    return qrt->import_map ? JS_UNDEFINED : JS_EXCEPTION;
}

/* Fail with an error that can't be thrown to the caller, such as that of an event
 * listener. */
static JSValue tjs__js_report_uncaught(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    /* The first one ends the program, so there is no second one. */
    if (JS_IsUninitialized(qrt->reported_error)) {
        qrt->reported_error = JS_DupValue(ctx, argv[0]);
    }

    return JS_UNDEFINED;
}

static void tjs__run_microtasks(TJSRuntime *qrt);

static JSValue tjs__js_drain_microtasks(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    /* Re-entrancy guard: mirrors the HTML spec's "performing a microtask
     * checkpoint" flag.  Without this, draining microtasks inside
     * fireEvent can cause unbounded nesting of JS_ExecutePendingJob
     * when a microtask fires another event. */
    if (qrt->draining_microtasks) {
        return JS_UNDEFINED;
    }

    qrt->draining_microtasks = true;
    tjs__run_microtasks(qrt);
    qrt->draining_microtasks = false;

    return JS_UNDEFINED;
}

static JSValue tjs__sync_read_file(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *filename = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!filename) {
        return JS_EXCEPTION;
    }

    /* This looks for the source map of a program that has already been read. A FIFO or a terminal
     * would wait for someone to write the program a second time. */
    uv_fs_t req;
    int r = uv_fs_stat(NULL, &req, filename, NULL);
    bool is_regular = r == 0 && (req.statbuf.st_mode & S_IFMT) == S_IFREG;
    uv_fs_req_cleanup(&req);
    if (!is_regular) {
        JS_FreeCString(ctx, filename);
        return JS_UNDEFINED;
    }

    TBuf dbuf;
    tbuf_init(ctx, &dbuf);
    r = tjs__load_file(ctx, &dbuf, filename);
    JS_FreeCString(ctx, filename);

    if (r != 0) {
        tbuf_free(&dbuf);
        return JS_UNDEFINED;
    }

    JSValue ret = TJS_NewUint8Array(ctx, dbuf.buf, dbuf.size);
    if (JS_IsException(ret)) {
        tbuf_free(&dbuf);
    }
    return ret;
}

static JSValue tjs__set_import_map_resolver(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    JS_FreeValue(ctx, qrt->builtins.import_map_resolver);
    tjs__free(qrt->import_map_dir);
    qrt->import_map_dir = tjs__current_module_dir(ctx);

    if (argc > 0 && JS_IsFunction(ctx, argv[0])) {
        qrt->builtins.import_map_resolver = JS_DupValue(ctx, argv[0]);
    } else {
        qrt->builtins.import_map_resolver = JS_UNDEFINED;
    }

    return JS_UNDEFINED;
}

static void tjs__bootstrap_core(JSContext *ctx, JSValue ns) {
    tjs__mod_channel_init(ctx, ns);
    tjs__mod_clone_init(ctx, ns);
    tjs__mod_dns_init(ctx, ns);
    tjs__mod_engine_init(ctx, ns);
    tjs__mod_error_init(ctx, ns);
#ifdef TJS_HAVE_FFI
    tjs__mod_ffi_init(ctx, ns);
#endif
    tjs__mod_fs_init(ctx, ns);
    tjs__mod_fswatch_init(ctx, ns);
    tjs__mod_os_init(ctx, ns);
    tjs__mod_process_init(ctx, ns);
    tjs__mod_signals_init(ctx, ns);
#ifdef TJS_HAVE_SQLITE
    tjs__mod_sqlite3_init(ctx, ns);
#endif
    tjs__mod_streams_init(ctx, ns);
    tjs__mod_tls_init(ctx, ns);
    tjs__mod_sys_init(ctx, ns);
    tjs__mod_text_coding_init(ctx, ns);
    tjs__mod_timers_init(ctx, ns);
    tjs__mod_udp_init(ctx, ns);
    tjs__mod_url_init(ctx, ns);
#ifdef TJS_HAVE_WASM
    tjs__mod_wasm_init(ctx, ns);
#endif
    tjs__mod_worker_init(ctx, ns);
    tjs__mod_hashing_init(ctx, ns);
    tjs__mod_httpclient_init(ctx, ns);
    tjs__mod_miniz_init(ctx, ns);
    tjs__webcrypto_init(ctx, ns);
    tjs__mod_ws_init(ctx, ns);
    tjs__mod_httpserver_init(ctx, ns);
#ifndef _WIN32
    tjs__mod_posix_socket_init(ctx, ns);
#endif

    /* Internal helpers. */
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "drainMicrotasks",
                              JS_NewCFunction(ctx, tjs__js_drain_microtasks, "drainMicrotasks", 0),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "setCookieJarPath",
                              JS_NewCFunction(ctx, tjs__set_cookie_jar_path, "setCookieJarPath", 1),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "setCABundlePath",
                              JS_NewCFunction(ctx, tjs__set_ca_bundle_path, "setCABundlePath", 1),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "setExtraCACerts",
                              JS_NewCFunction(ctx, tjs__set_extra_ca_certs, "setExtraCACerts", 1),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "setUseSystemCA",
                              JS_NewCFunction(ctx, tjs__set_use_system_ca, "setUseSystemCA", 0),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "setPreloads",
                              JS_NewCFunction(ctx, tjs__set_preloads, "setPreloads", 1),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "setInitialImportMap",
                              JS_NewCFunction(ctx, tjs__set_initial_import_map, "setInitialImportMap", 1),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "syncReadFile",
                              JS_NewCFunction(ctx, tjs__sync_read_file, "syncReadFile", 1),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "setImportMapResolver",
                              JS_NewCFunction(ctx, tjs__set_import_map_resolver, "setImportMapResolver", 1),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "realModuleName",
                              JS_NewCFunction(ctx, tjs__real_module_name, "realModuleName", 1),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "captureEvalDir",
                              JS_NewCFunction(ctx, tjs__capture_eval_dir, "captureEvalDir", 0),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "reportUncaught",
                              JS_NewCFunction(ctx, tjs__js_report_uncaught, "reportUncaught", 1),
                              JS_PROP_C_W_E);
}

JSValue tjs__get_args(JSContext *ctx) {
    JSValue args = JS_NewArray(ctx);
    for (int i = 0; i < tjs__argc; i++) {
        JS_SetPropertyUint32(ctx, args, i, JS_NewString(ctx, tjs__argv[i]));
    }
    return args;
}

static JSValue tjs__dispatch_event(JSContext *ctx, JSValue *event) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    /* Cleared at the start of teardown; nothing to dispatch to once it's gone. */
    if (JS_IsUndefined(qrt->builtins.fire_global_event_func)) {
        return JS_UNDEFINED;
    }

    return JS_Call(ctx, qrt->builtins.fire_global_event_func, JS_UNDEFINED, 1, event);
}

/* Fire a cancelable 'error' event at the global scope. Returns whether a listener
 * canceled it. JS goes on then, as in Node.js after an 'uncaughtException' listener. */
static bool tjs__dispatch_error(JSContext *ctx, JSValue exc) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    /* Chiefly the interrupt that aborts the running JS of a terminated worker. */
    if (!tjs__can_run_js(qrt)) {
        return false;
    }

    JSValue ret = JS_Call(ctx, qrt->builtins.dispatch_error_func, JS_UNDEFINED, 1, &exc);
    if (JS_IsException(ret)) {
        JS_FreeValue(ctx, JS_GetException(ctx));
        return false;
    }

    bool handled = JS_ToBool(ctx, ret);
    JS_FreeValue(ctx, ret);

    return handled;
}

/* Takes ownership of `error`. It replaces one that a nested microtask checkpoint
 * (fireEvent) recorded while the JS that now failed was still running. */
static void tjs__stop_with_error(TJSRuntime *qrt, JSValue error) {
    JS_FreeValue(qrt->ctx, qrt->uncaught_error);
    qrt->uncaught_error = error;
    TJS_Stop(qrt);
}

/* Stop because of a reported error, unless the JS that caused it is still running or
 * has thrown something itself. That goes for its microtasks as well if it is one. */
static void tjs__stop_with_reported(TJSRuntime *qrt) {
    if (JS_IsUninitialized(qrt->reported_error) || qrt->callback_depth > 0) {
        return;
    }

    JSValue error = qrt->reported_error;
    qrt->reported_error = JS_UNINITIALIZED;

    if (!tjs__can_run_js(qrt)) {
        JS_FreeValue(qrt->ctx, error);
        return;
    }

    tjs__worker_post_error(qrt->ctx, error);
    tjs__stop_with_error(qrt, error);
}

void tjs__handle_uncaught(JSContext *ctx) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    JSValue exc = JS_GetException(ctx);

    /* Runs JS, so it must come before the error is recorded. */
    if (tjs__dispatch_error(ctx, exc)) {
        JS_FreeValue(ctx, exc);
        return;
    }

    tjs__worker_post_error(ctx, exc);
    tjs__stop_with_error(qrt, exc);
}

static void uv__maybe_idle(TJSRuntime *qrt);

static void tjs__pending_rejections_add(TJSRuntime *qrt, JSContext *ctx, JSValue promise, JSValue reason) {
    TJSPendingRejection *pr = js_malloc(ctx, sizeof(*pr));
    if (!pr) {
        return;
    }
    pr->promise = JS_DupValue(ctx, promise);
    pr->reason = JS_DupValue(ctx, reason);
    list_add_tail(&pr->link, &qrt->pending_rejections);
    /* The tracker can fire from inside a libuv callback (e.g. when an
     * async finally completes during the close phase).  Make sure the loop
     * runs at least one more iteration so the check phase can dispatch the
     * 'unhandledrejection' event; otherwise the rejection would be lost. */
    uv__maybe_idle(qrt);
}

static void tjs__pending_rejections_remove(TJSRuntime *qrt, JSContext *ctx, JSValue promise) {
    struct list_head *el, *el1;
    list_for_each_safe(el, el1, &qrt->pending_rejections) {
        TJSPendingRejection *pr = list_entry(el, TJSPendingRejection, link);
        if (JS_VALUE_GET_PTR(pr->promise) == JS_VALUE_GET_PTR(promise)) {
            JS_FreeValue(ctx, pr->promise);
            JS_FreeValue(ctx, pr->reason);
            list_del(&pr->link);
            js_free(ctx, pr);
            return;
        }
    }
}

static void tjs__pending_rejections_clear(TJSRuntime *qrt, JSContext *ctx) {
    struct list_head *el, *el1;
    list_for_each_safe(el, el1, &qrt->pending_rejections) {
        TJSPendingRejection *pr = list_entry(el, TJSPendingRejection, link);
        JS_FreeValue(ctx, pr->promise);
        JS_FreeValue(ctx, pr->reason);
        list_del(&pr->link);
        js_free(ctx, pr);
    }
}

static void tjs__promise_rejection_tracker(JSContext *ctx,
                                           JSValue promise,
                                           JSValue reason,
                                           bool is_handled,
                                           void *opaque) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    if (!is_handled) {
        /* Defer event dispatch: the promise may get a handler attached
         * synchronously (e.g. Promise.reject(x).catch(fn)) before the
         * current microtask batch completes. Record the rejection and
         * process it after all pending jobs have been executed, matching
         * browser/Node.js behavior. */
        tjs__pending_rejections_add(qrt, ctx, promise, reason);
    } else {
        /* The rejection is now handled (e.g. via .catch() or await in
         * try/catch). Remove it from the pending list so no event fires. */
        tjs__pending_rejections_remove(qrt, ctx, promise);
    }
}

static void uv__stop(uv_async_t *handle) {
    TJSRuntime *qrt = handle->data;
    CHECK_NOT_NULL(qrt);

    uv_stop(&qrt->loop);
}

/* Polled by QuickJS while JS executes. */
static int tjs__worker_interrupt_handler(JSContext *ctx, void *opaque) {
    TJSRuntime *qrt = opaque;
    return atomic_load(&qrt->terminating);
}

void TJS_DefaultOptions(TJSRunOptions *options) {
    static TJSRunOptions default_options = { .mem_limit = 0, .stack_size = TJS__DEFAULT_STACK_SIZE };

    memcpy(options, &default_options, sizeof(*options));
}

TJSRuntime *TJS_NewRuntime(void) {
    TJSRunOptions options;
    TJS_DefaultOptions(&options);
    return TJS_NewRuntimeInternal(false, &options);
}

TJSRuntime *TJS_NewRuntimeOptions(TJSRunOptions *options) {
    return TJS_NewRuntimeInternal(false, options);
}

int tjs__class_register(JSContext *ctx, TJSClass c, const JSClassDef *def) {
    TJSRuntime *qrt = JS_GetContextOpaque(ctx);
    JSRuntime *rt = JS_GetRuntime(ctx);

    if (qrt->class_ids[c] != 0 && JS_IsRegisteredClass(rt, qrt->class_ids[c])) {
        return 0;
    }

    JSClassID id = JS_NewClassID(rt, &qrt->class_ids[c]);
    if (JS_NewClass(rt, id, def) < 0) {
        JS_ThrowPlainError(ctx, "failed to register class %s", def->class_name);
        return -1;
    }

    return 0;
}

TJSRuntime *TJS_NewRuntimeWorker(void) {
    TJSRunOptions options;
    TJS_DefaultOptions(&options);
    return TJS_NewRuntimeInternal(true, &options);
}

static uv_once_t tjs__global_once = UV_ONCE_INIT;

/* Process-wide library setup. Runs once, from the first runtime (the main
 * thread's), before anything can touch mbedtls or lws; Workers' runtimes must
 * not redo it while other threads are already using those libraries. */
static void tjs__global_init(void) {
#ifdef _WIN32
    tjs__mbedtls_threading_init();
#endif
    tjs__lws_setup();
#ifdef TJS_HAVE_WASM
    tjs__wasm_global_init();
#endif
}

TJSRuntime *TJS_NewRuntimeInternal(bool is_worker, TJSRunOptions *options) {
    uv_once(&tjs__global_once, tjs__global_init);

    JSRuntime *rt = NULL;
    JSContext *ctx = NULL;
    TJSRuntime *qrt = tjs__mallocz(sizeof(*qrt));

    tjs__lws_init_log_cx(qrt);

    memcpy(&qrt->options, options, sizeof(*options));

    rt = JS_NewRuntime2(&tjs_mf, NULL);
    CHECK_NOT_NULL(rt);
    qrt->rt = rt;

#ifndef NDEBUG
    JS_SetDumpFlags(rt, JS_DUMP_LEAKS);
#endif

    ctx = JS_NewContext(rt);
    CHECK_NOT_NULL(ctx);
    qrt->ctx = ctx;

    JS_SetRuntimeOpaque(rt, qrt);
    JS_SetContextOpaque(ctx, qrt);
    qrt->uncaught_error = JS_UNINITIALIZED;
    qrt->entry_promise = JS_UNDEFINED;
    qrt->reported_error = JS_UNINITIALIZED;

    /* Set memory limit */
    JS_SetMemoryLimit(rt, options->mem_limit);

    /* Set stack size */
    JS_SetMaxStackSize(rt, options->stack_size);

    /* SharedArrayBuffer functions */
    JS_SetSharedArrayBufferFunctions(rt, &tjs_sf);

    /* Worker support */
    qrt->is_worker = is_worker;
    JS_SetCanBlock(rt, is_worker);
    atomic_init(&qrt->terminating, false);
    atomic_init(&qrt->in_blocking_op, false);
    atomic_init(&qrt->in_ffi_call, false);
    if (is_worker) {
        JS_SetInterruptHandler(rt, tjs__worker_interrupt_handler, qrt);
    }

    CHECK_EQ(uv_loop_init(&qrt->loop), 0);

    /* handle which runs the job queue */
    CHECK_EQ(uv_prepare_init(&qrt->loop, &qrt->jobs.prepare), 0);
    qrt->jobs.prepare.data = qrt;

    /* handle to prevent the loop from blocking for i/o when there are pending jobs. */
    CHECK_EQ(uv_idle_init(&qrt->loop, &qrt->jobs.idle), 0);
    qrt->jobs.idle.data = qrt;

    /* handle which runs the job queue */
    CHECK_EQ(uv_check_init(&qrt->loop, &qrt->jobs.check), 0);
    qrt->jobs.check.data = qrt;

    /* handle for stopping this runtime (also works from another thread) */
    CHECK_EQ(uv_async_init(&qrt->loop, &qrt->stop, uv__stop), 0);
    qrt->stop.data = qrt;

    tjs__lws_keepalive_init(qrt);

    /* loader for ES modules */
    qrt->module_names = JS_NewObjectProto(ctx, JS_NULL);
    qrt->module_dirs = JS_NewObjectProto(ctx, JS_NULL);
    qrt->module_imports = JS_NewObjectProto(ctx, JS_NULL);
    JS_SetModuleLoaderFunc2(rt, tjs_module_normalizer, tjs_module_loader, tjs_module_attr_checker, qrt);
    JS_SetBuiltinModuleFunc(rt, tjs__is_builtin_module);

    /* unhandled promise rejection tracker */
    JS_SetHostPromiseRejectionTracker(rt, tjs__promise_rejection_tracker, NULL);

    /* start bootstrap */
    JSValue global_obj = JS_GetGlobalObject(ctx);
    JSValue core = JS_NewObjectProto(ctx, JS_NULL);

    CHECK_EQ(JS_DefinePropertyValueStr(ctx, core, "isWorker", JS_NewBool(ctx, is_worker), JS_PROP_C_W_E), true);

    qrt->builtins.import_map_resolver = JS_UNDEFINED;
    qrt->builtins.internal_message_pipe = JS_UNDEFINED;
    qrt->builtins.create_transferred_func = JS_UNDEFINED;
    qrt->builtins.wasm_funcref_to_js_func = JS_UNDEFINED;
    qrt->builtins.wasm_funcref_from_js_func = JS_UNDEFINED;
    qrt->builtins.internal_core = core;
    qrt->builtins.clone_write_func = JS_UNDEFINED;
    qrt->builtins.clone_read_func = JS_UNDEFINED;

    JSValue symbol_ctor = JS_GetPropertyStr(ctx, global_obj, "Symbol");
    JSValue symbol_iterator = JS_GetPropertyStr(ctx, symbol_ctor, "iterator");
    CHECK(JS_IsSymbol(symbol_iterator));
    qrt->builtins.symbol_iterator = JS_ValueToAtom(ctx, symbol_iterator);
    JS_FreeValue(ctx, symbol_iterator);
    JS_FreeValue(ctx, symbol_ctor);

    tjs__bootstrap_core(ctx, core);

    CHECK_EQ(tjs__eval_bytecode(ctx, tjs__polyfills, tjs__polyfills_size, true, NULL), 0);
    CHECK_EQ(tjs__eval_bytecode(ctx, tjs__core, tjs__core_size, true, NULL), 0);

    /* Load some builtin references for easy access */
    qrt->builtins.fire_global_event_func = JS_GetPropertyStr(ctx, core, "fireGlobalEvent");
    CHECK_EQ(JS_IsUndefined(qrt->builtins.fire_global_event_func), 0);
    qrt->builtins.promise_event_ctor = JS_GetPropertyStr(qrt->ctx, global_obj, "PromiseRejectionEvent");
    CHECK_EQ(JS_IsUndefined(qrt->builtins.promise_event_ctor), 0);
    qrt->builtins.dispatch_error_func = JS_GetPropertyStr(ctx, core, "dispatchError");
    CHECK_EQ(JS_IsUndefined(qrt->builtins.dispatch_error_func), 0);

    /* end bootstrap */
    JS_FreeValue(ctx, global_obj);

#ifdef TJS_HAVE_WASM
    /* WASM */
    RuntimeInitArgs wasm_init_args;
    memset(&wasm_init_args, 0, sizeof(wasm_init_args));
    wasm_init_args.mem_alloc_type = Alloc_With_Allocator;
    wasm_init_args.mem_alloc_option.allocator.malloc_func = tjs__wamr_malloc;
    wasm_init_args.mem_alloc_option.allocator.realloc_func = tjs__wamr_realloc;
    wasm_init_args.mem_alloc_option.allocator.free_func = tjs__free;
    CHECK_EQ(wasm_runtime_full_init(&wasm_init_args), true);
    qrt->wasm_ctx.initialized = true;
    qrt->wasm_ctx.stack_size = 512 * 1024;
#endif

    /* Timers */
    qrt->timers.timers = NULL;
    qrt->timers.next_timer = 1;

    /* Pending rejection tracking */
    init_list_head(&qrt->pending_rejections);

    /* Active native-handle self-pins (for teardown). */
    init_list_head(&qrt->handle_pins);

    return qrt;
}

void tjs__handle_pin(JSContext *ctx, TJSHandlePin *pin, JSValue obj) {
    if (JS_IsUndefined(pin->obj)) {
        pin->obj = JS_DupValue(ctx, obj);
        list_add_tail(&pin->link, &TJS_GetRuntime(ctx)->handle_pins);
    }
}

void tjs__handle_unpin(JSContext *ctx, TJSHandlePin *pin) {
    if (!JS_IsUndefined(pin->obj)) {
        /* Detach and clear the pin *before* releasing the reference: this drop
         * can be the last one and finalize the wrapper synchronously, and the
         * finalizer asserts the pin is already released. */
        JSValue obj = pin->obj;
        list_del(&pin->link);
        pin->obj = JS_UNDEFINED;
        JS_FreeValue(ctx, obj);
    }
}

void tjs__req_pin_acquire(JSContext *ctx, TJSReqPin *rp, JSValue obj) {
    if (rp->count++ == 0 && !JS_IsUndefined(obj)) {
        tjs__handle_pin(ctx, &rp->pin, obj);
    }
}

/* After tjs__release_pins has dropped the pin at teardown, the remaining
 * releases only decrement the count (unpinning an idle pin is a no-op). */
void tjs__req_pin_release(JSContext *ctx, TJSReqPin *rp) {
    CHECK_GT(rp->count, 0);
    if (--rp->count == 0) {
        tjs__handle_unpin(ctx, &rp->pin);
    }
}

/* Run every registered pin's `detach` hook at the very start of teardown. The
 * hook quiesces the handle so nothing dispatches into the half-torn-down
 * runtime, but its exact job differs by who owns the handle's close:
 *  - lws-backed handles (httpclient, ws): lws owns the close
 *    (lws_context_destroy, later in teardown), so the hook only clears the JS
 *    callbacks; the close callback then finds no handler and dispatches nothing.
 *  - libuv-backed handles: we own the close, so the hook begins it (maybe_close
 *    -> uv_close). This decouples closing from the GC — the handle is closed
 *    even if a wrapper turns out to be reachable and survives the teardown GC.
 *    The wrapper is still pinned here, so its struct is freed later (finalizer,
 *    once release_pins lets the GC collect it); and its dispatch during the
 *    post-GC drain is suppressed by the per-object `finalized` flag the
 *    finalizer sets, so `detach` need not clear libuv callbacks. */
void tjs__detach_handles(TJSRuntime *qrt) {
    struct list_head *el;
    list_for_each(el, &qrt->handle_pins) {
        TJSHandlePin *pin = list_entry(el, TJSHandlePin, link);
        if (pin->detach) {
            pin->detach(pin);
        }
    }
}

void tjs__release_pins(TJSRuntime *qrt) {
    /* Drop every self-pin so the wrappers become collectable. Lift the whole
     * list into a local head first, then release each entry: a wrapper stays
     * alive via its own pin until we free it, so the move frees nothing, and the
     * release pass no longer walks the shared list — a cascading finalizer that
     * touches handle_pins can't corrupt the traversal. */
    struct list_head pins;
    list_splice_init(&pins, &qrt->handle_pins);
    while (!list_empty(&pins)) {
        TJSHandlePin *pin = list_entry(pins.next, TJSHandlePin, link);
        JSValue obj = pin->obj;
        list_del(&pin->link);
        pin->obj = JS_UNDEFINED;
        JS_FreeValue(qrt->ctx, obj);
    }
}

/* Must not run inside an lws callback (see lws-evlib.c). */
static void tjs__lws_teardown(TJSRuntime *qrt) {
    if (qrt->lws.ctx) {
        lws_context_destroy(qrt->lws.ctx);
        qrt->lws.ctx = NULL;
    }

    for (int i = 0; i < qrt->lws.no_proxy_count; i++) {
        js_free(qrt->ctx, qrt->lws.no_proxy_entries[i]);
    }
    js_free(qrt->ctx, qrt->lws.no_proxy_entries);
    qrt->lws.no_proxy_entries = NULL;
    qrt->lws.no_proxy_count = 0;

    js_free(qrt->ctx, qrt->lws.cookie_jar_path);
    qrt->lws.cookie_jar_path = NULL;
    js_free(qrt->ctx, qrt->lws.ca_bundle_path);
    qrt->lws.ca_bundle_path = NULL;
    tjs__strv_free(qrt->ctx, qrt->lws.extra_ca_certs);
    qrt->lws.extra_ca_certs = NULL;
    js_free(qrt->ctx, qrt->lws.ca_certs_data);
    qrt->lws.ca_certs_data = NULL;
}

void TJS_FreeRuntime(TJSRuntime *qrt) {
    qrt->tearing_down = true;

    /* A worker runtime is usually freed on the thread that terminated it, not the one
     * that created it. Re-anchor QuickJS's stack check on this thread, or
     * whatever still calls into it can fail with a bogus stack overflow. */
    JS_UpdateStackTop(qrt->rt);

    /* Quiesce every active native handle before dismantling anything else, so no
     * handle callback can fire into a half-torn-down runtime: libuv-backed
     * handles begin closing (their close no longer waits on the GC collecting
     * the wrapper), and lws-backed handles clear their JS callbacks. */
    tjs__detach_handles(qrt);

    /* No JS runs from here on (tjs__can_run_js), so drop what only it needs. */
    JS_SetHostPromiseRejectionTracker(qrt->rt, NULL, NULL);
    tjs__pending_rejections_clear(qrt, qrt->ctx);
    JS_FreeValue(qrt->ctx, qrt->builtins.fire_global_event_func);
    qrt->builtins.fire_global_event_func = JS_UNDEFINED;
    JS_FreeValue(qrt->ctx, qrt->builtins.promise_event_ctor);
    qrt->builtins.promise_event_ctor = JS_UNDEFINED;
    JS_FreeValue(qrt->ctx, qrt->builtins.dispatch_error_func);
    qrt->builtins.dispatch_error_func = JS_UNDEFINED;
    JS_FreeValue(qrt->ctx, qrt->builtins.clone_write_func);
    qrt->builtins.clone_write_func = JS_UNDEFINED;
    JS_FreeValue(qrt->ctx, qrt->builtins.clone_read_func);
    qrt->builtins.clone_read_func = JS_UNDEFINED;
    JS_FreeValue(qrt->ctx, qrt->builtins.import_map_resolver);
    qrt->builtins.import_map_resolver = JS_UNDEFINED;
    JS_FreeValue(qrt->ctx, qrt->builtins.create_transferred_func);
    qrt->builtins.create_transferred_func = JS_UNDEFINED;
    JS_FreeValue(qrt->ctx, qrt->builtins.wasm_funcref_to_js_func);
    qrt->builtins.wasm_funcref_to_js_func = JS_UNDEFINED;
    JS_FreeValue(qrt->ctx, qrt->builtins.wasm_funcref_from_js_func);
    qrt->builtins.wasm_funcref_from_js_func = JS_UNDEFINED;
    JS_FreeValue(qrt->ctx, qrt->builtins.internal_core);
    qrt->builtins.internal_core = JS_UNDEFINED;
    JS_FreeValue(qrt->ctx, qrt->builtins.internal_message_pipe);
    qrt->builtins.internal_message_pipe = JS_UNDEFINED;
    JS_FreeAtom(qrt->ctx, qrt->builtins.symbol_iterator);
    qrt->builtins.symbol_iterator = JS_ATOM_NULL;

    /* Close all core loop handles. */
    uv_close((uv_handle_t *) &qrt->jobs.prepare, NULL);
    uv_close((uv_handle_t *) &qrt->jobs.idle, NULL);
    uv_close((uv_handle_t *) &qrt->jobs.check, NULL);
    uv_close((uv_handle_t *) &qrt->stop, NULL);
    /* The connections that the lws teardown below closes still unref keepalive,
     * which libuv ignores on a closing handle. */
    uv_close((uv_handle_t *) &qrt->lws.keepalive, NULL);

    /* Destroy all timers */
    tjs__destroy_timers(qrt);

    /* Destroy lws context. Must happen before freeing the JS engine
     * so that any remaining WSI_DESTROY callbacks can release GC refs. */
    tjs__lws_teardown(qrt);

    /* Drop the GC-invisible self-pins that keep actively reading/listening/
     * running native handles alive (set on an abnormal exit, when JS never
     * closed them). The handles are already closing (tjs__detach_handles above);
     * releasing the pins lets the GC collect the wrappers so their finalizers
     * run — freeing each struct once its close completes, and setting the
     * `finalized` flag that suppresses dispatch during the drain below. Draining
     * the loop here — while the runtime and the shared TLS context are still
     * alive — lets the resulting close (and any canceled request) callbacks run
     * safely, before anything they might touch is torn down.
     *
     * A request already running on the threadpool (fs, getaddrinfo,
     * uv_queue_work) can't be canceled, and the threadpool thread uses the loop
     * and the request struct (which JS owns) until it completes. So while any
     * request is in flight, block in UV_RUN_ONCE: its completion wakes the loop,
     * and its callback runs while the runtime is still alive. Every request on a
     * handle is canceled by the close tjs__detach_handles began, so only
     * threadpool work is waited for, and as no JS runs that could queue more, the
     * wait ends. The price: teardown (worker.terminate(), exit on an uncaught
     * error) blocks until running native work finishes, and hangs if it never
     * does (e.g. a read from a FIFO with no writer). Freeing memory that a
     * running thread still uses is worse. */
    tjs__release_pins(qrt);
    JS_RunGC(qrt->rt);
    while (qrt->loop.active_reqs.count > 0) {
        uv_run(&qrt->loop, UV_RUN_ONCE);
    }
    for (int i = 0; i < 32 && uv_loop_alive(&qrt->loop); i++) {
        uv_run(&qrt->loop, UV_RUN_NOWAIT);
    }
    CHECK(list_empty(&qrt->handle_pins));

    /* Destroy shared TLS context. */
    tjs__mod_tls_cleanup(qrt);

    tjs__strv_free(qrt->ctx, qrt->preloads);
    tjs__strv_free(qrt->ctx, qrt->import_map);
    tjs__free(qrt->eval_dir);
    tjs__free(qrt->import_map_dir);

    /* Destroy the JS engine. */
    JS_FreeValue(qrt->ctx, qrt->module_names);
    JS_FreeValue(qrt->ctx, qrt->module_dirs);
    JS_FreeValue(qrt->ctx, qrt->module_imports);
    JS_FreeValue(qrt->ctx, qrt->uncaught_error);
    JS_FreeValue(qrt->ctx, qrt->reported_error);
    JS_FreeContext(qrt->ctx);
    /* Finalizers look up class ids in qrt, so free qrt only after this. */
    JS_FreeRuntime(qrt->rt);

    /* Requests left uncompleted by an abnormal exit can leave pins behind. */
    tjs__free_buf_pins(qrt);

#ifdef TJS_HAVE_WASM
    /* Destroy WASM runtime. Finalizers use the state. */
    tjs__wasm_state_free(qrt);
    if (qrt->wasm_ctx.initialized) {
        wasm_runtime_destroy();
        qrt->wasm_ctx.initialized = false;
    }
#endif

    /* Cleanup loop. All handles should be closed. */
    int closed = 0;
    for (int i = 0; i < 5; i++) {
        if (uv_loop_close(&qrt->loop) == 0) {
            closed = 1;
            break;
        }
        uv_run(&qrt->loop, UV_RUN_NOWAIT);
    }
#ifndef NDEBUG
    if (!closed) {
        uv_print_all_handles(&qrt->loop, stderr);
    }
    CHECK_EQ(closed, 1);
#else
    (void) closed;
#endif

    /* Every lws object bound to the runtime's log context is gone: lws
     * finalizes them all inside lws_context_destroy (see lws-evlib.c). */
    assert(qrt->lws.log_cx.refcount == 0);

    tjs__free(qrt);
}

#ifdef _WIN32
static void tjs__invalid_parameter_handler(const wchar_t *expression,
                                           const wchar_t *function,
                                           const wchar_t *file,
                                           unsigned int line,
                                           uintptr_t reserved) {
    /* The default UCRT handler terminates the process (and may pop a Windows
     * Error Reporting dialog) when a CRT function receives an invalid
     * parameter. Override it with a no-op so the CRT function returns an error
     * instead, matching what other CLI runtimes (e.g. Node.js) do. */
    (void) expression;
    (void) function;
    (void) file;
    (void) line;
    (void) reserved;
}

static UINT tjs__prev_console_output_cp = 0;

static void tjs__restore_console_output_cp(void) {
    if (tjs__prev_console_output_cp != 0) {
        SetConsoleOutputCP(tjs__prev_console_output_cp);
    }
}
#endif

#ifndef _WIN32
/* Every connection takes a descriptor, and the soft limit is often low (256 on
 * macOS, 1024 on Linux) only for the sake of programs that use select(). Raise
 * it as far as the hard limit allows, like Node does. */
static void tjs__raise_fd_limit(void) {
    struct rlimit lim;

    if (getrlimit(RLIMIT_NOFILE, &lim) != 0 || lim.rlim_cur == lim.rlim_max) {
        return;
    }

    rlim_t min = lim.rlim_max;
    rlim_t max = lim.rlim_max;

    /* macOS has no hard limit by default, but refuses more than its
     * kern.maxfilesperproc: search for what it takes. */
    if (lim.rlim_max == RLIM_INFINITY) {
        min = lim.rlim_cur;
        max = 1 << 20;
        if (min >= max) {
            return;
        }
    }

    do {
        lim.rlim_cur = min + (max - min) / 2;
        if (setrlimit(RLIMIT_NOFILE, &lim) != 0) {
            max = lim.rlim_cur;
        } else {
            min = lim.rlim_cur;
        }
    } while (min + 1 < max);
}
#endif

/* Whoever starts the program can leave some of them closed (2>&-). The next descriptors to be
 * opened, such as the event loop's, would then be taken for stdin, stdout or stderr. */
static void tjs__open_missing_stdio(void) {
    for (int fd = STDIN_FILENO; fd <= STDERR_FILENO; fd++) {
#ifdef _WIN32
        HANDLE handle = (HANDLE) _get_osfhandle(fd);
        if (handle == INVALID_HANDLE_VALUE || GetFileType(handle) == FILE_TYPE_UNKNOWN) {
            /* The CRT keeps the number in use for a missing handle. */
            _close(fd);
            CHECK_EQ(_open("NUL", _O_RDWR), fd);
        }
#else
        if (fcntl(fd, F_GETFD) == -1) {
            CHECK_EQ(open("/dev/null", O_RDWR), fd);
        }
#endif
    }
}

#ifndef _WIN32
static int tjs__stdio_flags[STDERR_FILENO + 1];

static void tjs__save_stdio_flags(void) {
    for (int fd = STDIN_FILENO; fd <= STDERR_FILENO; fd++) {
        tjs__stdio_flags[fd] = fcntl(fd, F_GETFL);
        CHECK_NE(tjs__stdio_flags[fd], -1);
    }
}

/* libuv makes the pipes and terminals that it uses non-blocking, and other programs that use the
 * same pipe would fail with EAGAIN. And when macOS closes a terminal whose last descriptor is
 * non-blocking, it drops the output that nobody has read yet. */
static void tjs__restore_stdio_flags(void) {
    for (int fd = STDIN_FILENO; fd <= STDERR_FILENO; fd++) {
        int flags = fcntl(fd, F_GETFL);
        if (flags != -1 && (flags ^ tjs__stdio_flags[fd]) & O_NONBLOCK) {
            fcntl(fd, F_SETFL, flags ^ O_NONBLOCK);
        }
    }
}

/* The functions registered with atexit() don't run when a signal ends the process, and the terminal
 * would stay in raw mode. */
static void tjs__restore_stdio_and_die(int signum) {
    uv_tty_reset_mode();
    tjs__restore_stdio_flags();

    /* Takes effect when this handler returns, because signals are blocked until then. SA_RESETHAND
     * has brought the default action back. */
    raise(signum);
}

static void tjs__restore_stdio_on_signal(int signum) {
    struct sigaction sa;
    CHECK_EQ(sigaction(signum, NULL, &sa), 0);

    /* Shells do this with SIGINT for a program that a script runs in the background. */
    if (sa.sa_handler == SIG_IGN) {
        return;
    }

    sa = (struct sigaction){ .sa_handler = tjs__restore_stdio_and_die, .sa_flags = SA_RESETHAND };
    /* With SIGTTOU blocked, a background process can restore the terminal too. */
    sigfillset(&sa.sa_mask);
    CHECK_EQ(sigaction(signum, &sa, NULL), 0);
}
#endif

void TJS_Initialize(int argc, char **argv) {
    tjs__open_missing_stdio();
#ifndef _WIN32
    tjs__save_stdio_flags();
    atexit(tjs__restore_stdio_flags);

    /* The same signals as in Node.js. */
    tjs__restore_stdio_on_signal(SIGINT);
    tjs__restore_stdio_on_signal(SIGTERM);
#endif

    CHECK_EQ(0, uv_replace_allocator(tjs__malloc, tjs__realloc, tjs__calloc, tjs__free));

    /* uv_setup_args only copies argv on Unix (and not at all if that allocation fails), so keep
     * our own copy: runtimes created later (e.g. Workers) read it, and the caller may free theirs. */
    argv = uv_setup_args(argc, argv);

    size_t size = (argc + 1) * sizeof(char *);
    for (int i = 0; i < argc; i++) {
        size += strlen(argv[i]) + 1;
    }

    tjs__argv = tjs__malloc(size);
    CHECK_NOT_NULL(tjs__argv);

    char *p = (char *) (tjs__argv + argc + 1);
    for (int i = 0; i < argc; i++) {
        size_t len = strlen(argv[i]) + 1;
        memcpy(p, argv[i], len);
        tjs__argv[i] = p;
        p += len;
    }
    tjs__argv[argc] = NULL;
    tjs__argc = argc;

    setvbuf(stdout, NULL, _IONBF, 0);
    setvbuf(stderr, NULL, _IONBF, 0);

#ifdef _WIN32
    _setmode(_fileno(stdout), _O_BINARY);
    _setmode(_fileno(stderr), _O_BINARY);

    /* Make sure conmsole is set to UTF-8 so our output doesn't get garbled. */
    tjs__prev_console_output_cp = GetConsoleOutputCP();
    if (tjs__prev_console_output_cp != 0 && tjs__prev_console_output_cp != CP_UTF8) {
        SetConsoleOutputCP(CP_UTF8);
        atexit(tjs__restore_console_output_cp);
    }

    /* CLI tool: never block on GUI error dialogs. Suppress the WER crash dialog
     * and the OS critical-error message box (e.g. device-not-ready). */
    SetErrorMode(GetErrorMode() | SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
    _set_invalid_parameter_handler(tjs__invalid_parameter_handler);
#endif

#ifdef SIGPIPE
    signal(SIGPIPE, SIG_IGN);
#endif

#ifndef _WIN32
    tjs__raise_fd_limit();
#endif
}

JSContext *TJS_GetJSContext(TJSRuntime *qrt) {
    return qrt->ctx;
}

TJSRuntime *TJS_GetRuntime(JSContext *ctx) {
    return JS_GetContextOpaque(ctx);
}

static void uv__idle_cb(uv_idle_t *handle) {
    // Noop
}

static void uv__maybe_idle(TJSRuntime *qrt) {
    if (JS_IsJobPending(qrt->rt) || !list_empty(&qrt->pending_rejections)) {
        CHECK_EQ(uv_idle_start(&qrt->jobs.idle, uv__idle_cb), 0);
    } else {
        CHECK_EQ(uv_idle_stop(&qrt->jobs.idle), 0);
    }
}

static void uv__prepare_cb(uv_prepare_t *handle) {
    TJSRuntime *qrt = handle->data;
    CHECK_NOT_NULL(qrt);

    uv__maybe_idle(qrt);

    /* libuv is about to work out how long to sleep until the next timer. Its clock is
     * still from before the timer callbacks that ran last, and they take time too. */
    uv_update_time(handle->loop);
}

static void tjs__run_microtasks(TJSRuntime *qrt) {
    JSContext *ctx1;
    int err;

    /* From the callback that ran before the microtasks. */
    tjs__stop_with_reported(qrt);

    qrt->callback_depth++;
    while (tjs__can_run_js(qrt)) {
        err = JS_ExecutePendingJob(qrt->rt, &ctx1);
        if (err == 0) {
            break;
        }

        /* The other microtasks still run if a listener handles it. */
        if (err < 0) {
            tjs__handle_uncaught(ctx1);
        }
    }
    qrt->callback_depth--;

    tjs__stop_with_reported(qrt);
}

void tjs__drain_microtasks(JSContext *ctx) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    if (qrt->callback_depth > 0) {
        return;
    }

    tjs__run_microtasks(qrt);
}

static bool tjs__worker_terminating(TJSRuntime *qrt) {
    return qrt->is_worker && atomic_load(&qrt->terminating);
}

void tjs__check_rejections(JSContext *ctx) {
    /* Process deferred unhandled promise rejections.
     * The rejection tracker defers event dispatch to after all microtasks
     * have been processed, so that synchronously-caught rejections
     * (e.g. Promise.reject(x).catch(fn)) don't spuriously fire events. */
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    if (qrt->callback_depth > 0) {
        return;
    }

    /* Includes the rejections that listeners add meanwhile. As in Node.js, a
     * listener that always rejects another promise keeps this going forever.
     *
     * A terminated worker drops its rejections. Module evaluation turns the
     * interrupt that aborts a busy module body into a rejection of the module
     * promise, so this is where the abort itself usually shows up. */
    qrt->callback_depth++;
    while (tjs__can_run_js(qrt) && !list_empty(&qrt->pending_rejections)) {
        /* A listener can handle any pending promise, which frees its entry. So own
         * this one before running JS, and look up the next one only afterwards. */
        TJSPendingRejection *pr = list_entry(qrt->pending_rejections.next, TJSPendingRejection, link);
        JSValue promise = pr->promise;
        JSValue reason = pr->reason;
        list_del(&pr->link);
        js_free(ctx, pr);

        JSValue event_name = JS_NewString(ctx, "unhandledrejection");
        JSValue args[3];
        args[0] = event_name;
        args[1] = promise;
        args[2] = reason;

        JSValue event = JS_CallConstructor(ctx, qrt->builtins.promise_event_ctor, countof(args), args);
        JS_FreeValue(ctx, event_name);
        JS_FreeValue(ctx, promise);

        bool should_abort = false;

        /* User code can break the event constructor (e.g. by overwriting
         * globals it uses), so treat that as an unhandled rejection. */
        if (JS_IsException(event)) {
            if (!tjs__worker_terminating(qrt)) {
                tjs_dump_error(ctx);
            }
            should_abort = true;
        } else {
            JSValue ret = tjs__dispatch_event(ctx, &event);
            JS_FreeValue(ctx, event);

            if (JS_IsException(ret)) {
                /* Terminated mid-dispatch: TJS_Run drops the error silently. */
                if (!tjs__worker_terminating(qrt)) {
                    tjs_dump_error(ctx);
                }
                should_abort = true;
            } else if (JS_ToBool(ctx, ret)) {
                /* The event wasn't cancelled, abort. */
                should_abort = true;
            }

            JS_FreeValue(ctx, ret);
        }

        if (should_abort) {
            tjs__pending_rejections_clear(qrt, ctx);
            /* In a worker, an unhandled rejection that aborts the runtime should
             * also reach the parent. The 'unhandledrejection' event was already
             * dispatched at the worker global (or could not be constructed), so
             * just forward the reason. */
            if (qrt->is_worker) {
                tjs__worker_post_error(ctx, reason);
            }
            tjs__stop_with_error(qrt, reason);
            break;
        }

        JS_FreeValue(ctx, reason);
    }
    qrt->callback_depth--;

    /* From an 'unhandledrejection' listener. */
    tjs__stop_with_reported(qrt);
}

void tjs__execute_jobs(JSContext *ctx) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    if (!tjs__can_run_callback(qrt)) {
        return;
    }

    tjs__drain_microtasks(ctx);
    tjs__check_rejections(ctx);
}

static void uv__check_cb(uv_check_t *handle) {
    TJSRuntime *qrt = handle->data;
    CHECK_NOT_NULL(qrt);

    tjs__execute_jobs(qrt->ctx);

    uv__maybe_idle(qrt);
}

static bool tjs__fire_beforeunload(TJSRuntime *qrt) {
    static char code[] = "fireEvent => !fireEvent(globalThis, new Event('beforeunload', { cancelable: true }))";

    JSContext *ctx = qrt->ctx;
    qrt->callback_depth++;
    JSValue func = JS_Eval(ctx, code, strlen(code), "<beforeunload>", JS_EVAL_TYPE_GLOBAL);
    JSValue fire_event = JS_GetPropertyStr(ctx, qrt->builtins.internal_core, "fireEvent");
    JSValue ret = JS_Call(ctx, func, JS_UNDEFINED, 1, &fire_event);
    JS_FreeValue(ctx, fire_event);
    JS_FreeValue(ctx, func);
    bool prevented = false;

    /* fireEvent reports listener errors itself, so an exception here means
     * the dispatch failed (e.g. a broken Event or dispatchEvent). */
    if (JS_IsException(ret)) {
        tjs__handle_uncaught(ctx);
    } else {
        prevented = JS_ToBool(ctx, ret);
    }

    JS_FreeValue(ctx, ret);
    qrt->callback_depth--;
    tjs__execute_jobs(ctx);
    return prevented;
}

/* The exit code of Node.js for this. */
#define TJS__EXIT_UNSETTLED_TOP_LEVEL_AWAIT 13

/* core.entryName is the user's module that was evaluated last. */
static void tjs__warn_unsettled_top_level_await(TJSRuntime *qrt) {
    JSContext *ctx = qrt->ctx;
    JSValue entry = JS_GetPropertyStr(ctx, qrt->builtins.internal_core, "entryName");
    const char *name = JS_IsString(entry) ? JS_ToCString(ctx, entry) : NULL;

    if (name) {
        tjs__eprintf("Warning: Detected unsettled top-level await in %s\n", name);
    } else {
        tjs__eprintf("Warning: Detected unsettled top-level await\n");
    }

    JS_FreeCString(ctx, name);
    JS_FreeValue(ctx, entry);
}

/* main loop which calls the user JS callbacks */
int TJS_Run(TJSRuntime *qrt) {
    int ret = 0;

    CHECK_EQ(uv_prepare_start(&qrt->jobs.prepare, uv__prepare_cb), 0);
    uv_unref((uv_handle_t *) &qrt->jobs.prepare);
    CHECK_EQ(uv_check_start(&qrt->jobs.check, uv__check_cb), 0);
    uv_unref((uv_handle_t *) &qrt->jobs.check);

    uv_unref((uv_handle_t *) &qrt->stop);

    if (!qrt->is_worker) {
        /* If we are running the main interpreter, run the entrypoint. */
        ret = tjs__eval_bytecode(qrt->ctx, tjs__run_main, tjs__run_main_size, true, &qrt->entry_promise);
    }

    if (ret != 0) {
        return ret;
    }

    int r;
    for (;;) {
        /* A runtime that has stopped doesn't run its jobs any more, but can still get new
         * ones: freeing an object queues one if a FinalizationRegistry watches it. */
        do {
            uv__maybe_idle(qrt);
            r = uv_run(&qrt->loop, UV_RUN_DEFAULT);
        } while (r == 0 && tjs__can_run_callback(qrt) &&
                 (JS_IsJobPending(qrt->rt) || tjs__channel_ref_pending(&qrt->loop)));

        /* Only fire beforeunload for main runtime, not workers. */
        if (qrt->is_worker) {
            break;
        }

        /* A fatal error (unhandled rejection or uncaught exception) stopped the
         * loop: skip beforeunload. */
        if (tjs__has_uncaught_error(qrt)) {
            break;
        }

        /* If preventDefault() was not called, exit. */
        if (!tjs__fire_beforeunload(qrt)) {
            break;
        }

        /* preventDefault was called — let the loop deal with any new work
         * the handler may have scheduled. If nothing was scheduled,
         * uv_run will return immediately and we'd spin forever, so guard. */
        if (!JS_IsJobPending(qrt->rt) && !uv_loop_alive(&qrt->loop) && !tjs__channel_ref_pending(&qrt->loop)) {
            break;
        }
    }

    /* A terminated worker exits silently. An error that the parent knows of is up to
     * the parent: only that can tell whether anything handles it. */
    if (tjs__has_uncaught_error(qrt) && !tjs__worker_terminating(qrt)) {
        if (!qrt->error_posted) {
            tjs_dump_error1(qrt->ctx, qrt->uncaught_error);
        }
        ret = 1;
    } else if (JS_PromiseState(qrt->ctx, qrt->entry_promise) == JS_PROMISE_PENDING && tjs__can_run_callback(qrt)) {
        /* Nothing is left that could settle it, so the program ends before its end. */
        tjs__warn_unsettled_top_level_await(qrt);
        ret = TJS__EXIT_UNSETTLED_TOP_LEVEL_AWAIT;
    }

    JS_FreeValue(qrt->ctx, qrt->entry_promise);
    qrt->entry_promise = JS_UNDEFINED;

    return ret;
}

void TJS_Stop(TJSRuntime *qrt) {
    CHECK_NOT_NULL(qrt);
    uv_async_send(&qrt->stop);
}

void tjs__runtime_terminate(TJSRuntime *qrt) {
    CHECK_NOT_NULL(qrt);
    /* Set before the rest, so the worker sees the flag no later than what follows. */
    atomic_store(&qrt->terminating, true);
    JS_InterruptAtomicsWait(qrt->rt);
    TJS_Stop(qrt);
}

void tjs__runtime_exit(TJSRuntime *qrt, int status) {
    CHECK_NOT_NULL(qrt);
    if (qrt->is_worker) {
        tjs__runtime_terminate(qrt);
        return;
    }

    /* Reset TTY state (if it had changed) before exiting. */
    uv_tty_reset_mode();
    exit(status);
}

uv_loop_t *TJS_GetLoop(TJSRuntime *qrt) {
    return &qrt->loop;
}

int tjs__load_file(JSContext *ctx, TBuf *dbuf, const char *filename) {
    uv_fs_t req;
    uv_file fd;
    int r;

    r = uv_fs_open(NULL, &req, filename, O_RDONLY, 0, NULL);
    uv_fs_req_cleanup(&req);
    if (r < 0) {
        return r;
    }

    fd = r;
    char buf[64 * 1024];
    uv_buf_t b = uv_buf_init(buf, sizeof(buf));

    do {
        /* Without an offset, because pipes can't seek. */
        r = uv_fs_read(NULL, &req, fd, &b, 1, -1, NULL);
        uv_fs_req_cleanup(&req);
        if (r <= 0) {
            break;
        }
        r = tbuf_put(dbuf, (const uint8_t *) b.base, r);
        if (r != 0) {
            break;
        }
    } while (1);

    uv_fs_close(NULL, &req, fd, NULL);
    uv_fs_req_cleanup(&req);

    return r;
}

JSValue TJS_EvalModuleContent(JSContext *ctx,
                              const char *specifier,
                              bool is_main,
                              bool use_real_path,
                              const char *content,
                              size_t len) {
    /* Compile then run to be able to set import.meta */
    JSValue ret = JS_Eval(ctx, content, len, specifier, JS_EVAL_TYPE_MODULE | JS_EVAL_FLAG_COMPILE_ONLY);
    if (!JS_IsException(ret)) {
        js_module_set_import_meta(ctx, ret, use_real_path, is_main);
        ret = JS_EvalFunction(ctx, ret);
    }

    return ret;
}

JSValue TJS_EvalScript(JSContext *ctx, const char *filename) {
    TBuf dbuf;
    size_t dbuf_size;
    int r;
    JSValue ret;

    tbuf_init(ctx, &dbuf);
    r = tjs__load_file(ctx, &dbuf, filename);
    if (r != 0) {
        tbuf_free(&dbuf);
        JS_ThrowReferenceError(ctx, "could not load '%s' - %s: %s", filename, uv_err_name(r), uv_strerror(r));
        return JS_EXCEPTION;
    }

    dbuf_size = dbuf.size;

    /* Add null termination, required by JS_Eval. */
    tbuf_putc(&dbuf, '\0');

    ret = JS_Eval(ctx, (char *) dbuf.buf, dbuf_size - 1, filename, JS_EVAL_TYPE_GLOBAL);

    tbuf_free(&dbuf);
    return ret;
}

JSValue TJS_EvalModule(JSContext *ctx, const char *filename, bool is_main) {
    TBuf dbuf;
    size_t dbuf_size;
    int r;
    JSValue ret;
    char *name;

    /* The name that an import of this file gets, so that it finds this module. */
    if (tjs__is_file_url(filename)) {
        name = tjs__file_url_to_path(ctx, filename);
    } else {
        name = js_strdup(ctx, filename);
    }
    if (name) {
        name = tjs__resolve_module_links(ctx, NULL, name, NULL);
    }
    if (!name) {
        return JS_EXCEPTION;
    }

    /* A preload may have loaded this file. As in Node.js, it doesn't run again then, and its
     * import.meta.main stays false. */
    ret = JS_FindModule(ctx, name);
    if (!JS_IsUndefined(ret)) {
        js_free(ctx, name);
        return JS_IsException(ret) ? ret : JS_EvalFunction(ctx, ret);
    }

    tbuf_init(ctx, &dbuf);
    r = tjs__load_file(ctx, &dbuf, name);
    if (r != 0) {
        tbuf_free(&dbuf);
        JS_ThrowReferenceError(ctx, "could not load '%s' - %s: %s", name, uv_err_name(r), uv_strerror(r));
        js_free(ctx, name);
        return JS_EXCEPTION;
    }

    dbuf_size = dbuf.size;

    /* Add null termination, required by JS_Eval. */
    tbuf_putc(&dbuf, '\0');

    ret = TJS_EvalModuleContent(ctx, name, is_main, true, (char *) dbuf.buf, dbuf_size - 1);

    tbuf_free(&dbuf);
    js_free(ctx, name);
    return ret;
}
