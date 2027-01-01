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

#ifndef TJS_PRIVATE_H
#define TJS_PRIVATE_H

#include "list.h"
#include "tbuf.h"
#include "tjs.h"

#include <libwebsockets.h>
#include <mbedtls/x509_crt.h>
#include <quickjs.h>
#ifdef TJS_HAVE_SQLITE
#include <sqlite3.h>
#endif
#include <stdatomic.h>
#include <stdbool.h>
#ifndef _WIN32
#include <unistd.h>
#endif
#include <uv.h>
#ifdef TJS_HAVE_WASM
#include <wasm_export.h>
#endif

#ifndef STDIN_FILENO
#define STDIN_FILENO 0
#endif
#ifndef STDOUT_FILENO
#define STDOUT_FILENO 1
#endif
#ifndef STDERR_FILENO
#define STDERR_FILENO 2
#endif

#ifdef _MSC_VER
#define strncasecmp _strnicmp
#define strcasecmp  _stricmp
#endif

typedef struct TJSTimer TJSTimer;
typedef struct TJSBufPin TJSBufPin;

typedef struct {
    struct list_head link;
    JSValue promise;
    JSValue reason;
} TJSPendingRejection;

/* A native handle's GC-invisible self-pin, embedded in a struct to keep its JS
 * wrapper alive while a libuv operation is in flight. `obj` is a duplicated
 * reference to the wrapper that is deliberately NOT reported to the GC (so the
 * cycle collector can't free the wrapper mid-operation); `link` registers the
 * pin on TJSRuntime.handle_pins so teardown can drop it. `obj` is JS_UNDEFINED
 * (and the pin unlinked) when idle.
 *
 * `detach` quiesces the handle at the start of teardown. It must not touch the
 * pin itself. Its job depends on who owns the handle's close: lws-backed handles
 * clear their JS callbacks (lws closes them later, via lws_context_destroy),
 * while libuv-backed handles begin closing (maybe_close), so their close does not
 * depend on the GC collecting the wrapper. See tjs__detach_handles in vm.c. */
typedef struct TJSHandlePin {
    struct list_head link;
    JSValue obj;
    void (*detach)(struct TJSHandlePin *pin);
} TJSHandlePin;

/* Counted self-pin held while libuv requests (write, shutdown, send) are in
 * flight on a handle. Separate from the handle's read/listen/connect pin. */
typedef struct {
    TJSHandlePin pin;
    unsigned int count;
} TJSReqPin;

/* Native classes. Their JSClassIDs are allocated per runtime (TJSRuntime.class_ids),
 * since each runtime numbers its classes independently. */
typedef enum {
    TJS_CLASS_HTTPCLIENT,
    TJS_CLASS_HTTPSERVER,
    TJS_CLASS_WSCONN,
    TJS_CLASS_PORT,
    TJS_CLASS_BROADCAST,
    TJS_CLASS_FFI_POINTER,
    TJS_CLASS_FFI_EXTERNAL_AB,
    TJS_CLASS_FFI_TYPE,
    TJS_CLASS_UV_DLSYM,
    TJS_CLASS_FFI_CIF,
    TJS_CLASS_UV_LIB,
    TJS_CLASS_FFI_CLOSURE,
    TJS_CLASS_FILE,
    TJS_CLASS_DIR,
    TJS_CLASS_DIRENT,
    TJS_CLASS_STAT,
    TJS_CLASS_FSWATCH,
    TJS_CLASS_HASH,
    TJS_CLASS_COMPRESSOR,
    TJS_CLASS_DECOMPRESSOR,
    TJS_CLASS_SOCK,
    TJS_CLASS_PROCESS,
    TJS_CLASS_SQLITE3,
    TJS_CLASS_SQLITE3_STMT,
    TJS_CLASS_TCP,
    TJS_CLASS_TTY,
    TJS_CLASS_PIPE,
    TJS_CLASS_TLS,
    TJS_CLASS_UDP,
    TJS_CLASS_SIGNAL_HANDLER,
    TJS_CLASS_UTF8_DECODER,
    TJS_CLASS_URLSEARCHPARAMS,
    TJS_CLASS_URLSEARCHPARAMS_ITERATOR,
    TJS_CLASS_URL,
    TJS_CLASS_WASM_MODULE,
    TJS_CLASS_WASM_INSTANCE,
    TJS_CLASS_WASM_GLOBAL,
    TJS_CLASS_WASM_MEMORY,
    TJS_CLASS_WASM_TABLE,
    TJS_CLASS_WORKER,
    TJS_CLASS_WS,
    TJS_CLASS__COUNT
} TJSClass;

struct TJSRuntime {
    TJSRunOptions options;
    JSRuntime *rt;
    JSContext *ctx;
    uv_loop_t loop;
    struct {
        uv_check_t check;
        uv_idle_t idle;
        uv_prepare_t prepare;
    } jobs;
    uv_async_t stop;
    bool is_worker;
    /* Set by the parent thread when it reaps the worker, or by the worker itself in
     * tjs.exit(); read by the worker's interrupt handler to abort the running JS, and
     * by WAMR's interpreter to abort WebAssembly code: every instance has the address. */
    atomic_bool terminating;
    /* Whether the worker's thread may be waiting in a system call. It does not see
     * `terminating` there, so the parent thread interrupts the call. */
    atomic_bool in_blocking_op;
    /* Whether the worker's thread is in C code that can take long and that nothing can stop: a
     * function that JS called through FFI, or SQLite. False while that calls back into JS.
     * worker_reap() doesn't wait for it if it takes long. */
    atomic_bool in_c_call;
    /* The SQLite connection that the C code uses, or NULL. Only set while in_c_call is false. The
     * parent thread interrupts the query, and only looks at this while in_c_call is true. */
    struct sqlite3 *c_call_db;
    /* How the worker's thread and its parent agree on who frees this runtime. Both are guarded
     * by worker_lock in worker.c. */
    bool worker_ended;
    bool worker_detached;
    /* Set by self.close(): the callback that called it still finishes. */
    bool closing;
    /* Set once TJS_FreeRuntime has begun. */
    bool tearing_down;
    bool draining_microtasks;
    /* How many callbacks and microtask runs are on the stack. A native that JS calls
     * can call a handler before it returns (e.g. HttpClient.abort()). As in Node.js,
     * no microtask may run in the middle of the JS around it, which may also still
     * handle a promise that is rejected by then. So both wait until this is back to 0. */
    unsigned int callback_depth;
    /* The uncaught error that is stopping the runtime; TJS_Run dumps it before it
     * returns. JS_UNINITIALIZED when there is none, since JS can throw undefined.
     * It can't stay QuickJS's pending exception: the next `catch` would take it.
     *
     * JS could hide it by calling tjs.exit(0): see tjs__can_run_js. */
    JSValue uncaught_error;
    /* What an event listener threw, if nothing handled it: dispatchEvent() doesn't
     * throw it, so the JS that called it goes on and may still end otherwise. As in
     * Node.js, it stops the runtime once that JS is done: see tjs__stop_with_reported.
     * JS_UNINITIALIZED when there is none. */
    JSValue reported_error;
    /* Of the program's module, or of run-main, which awaits it: pending while a top-level
     * await is waiting. */
    JSValue entry_promise;
    /* Whether the parent has been told about the error that is stopping this worker. */
    bool error_posted;
#ifdef TJS_HAVE_WASM
    struct {
        bool initialized;
        uint32_t stack_size;
        struct TJSWasmState *state;
    } wasm_ctx;
#endif
    struct {
        struct lws_context *ctx;
        struct lws_vhost *vh_direct;
        struct lws_vhost *vh_http_proxy;
        struct lws_vhost *vh_https_proxy;
        char **no_proxy_entries;
        int no_proxy_count;
        bool no_proxy_wildcard;
        char *cookie_jar_path;
        char *ca_bundle_path;
        /* Certificates to trust on top of the bundle, NULL-terminated: the name of
         * the environment variable, then the absolute path it holds, and so on. */
        char **extra_ca_certs;
        /* Trust the CAs installed in the system too, unless a bundle was given. */
        bool use_system_ca;
        bool ca_certs_loaded;
        /* PEM of everything the three above add up to, NUL-terminated. NULL means
         * the embedded bundle alone. */
        uint8_t *ca_certs_data;
        unsigned int ca_certs_len;
        uv_async_t keepalive;
        int active_conns;
        /* Every lws context, vhost and wsi of this runtime binds to it. lws
         * refcounts its log context without a lock (LWS_MAX_SMP == 1), so
         * runtimes on different threads must not share lws's global one. It
         * must outlive all of them: see the assert in TJS_FreeRuntime. */
        lws_log_cx_t log_cx;
    } lws;
    struct {
        TJSTimer *timers;
        int64_t next_timer;
    } timers;
    struct {
        bool initialized;
        mbedtls_x509_crt cacert;
    } tls;
    struct {
        JSValue promise_event_ctor;
        JSValue fire_global_event_func;
        JSValue import_map_resolver;
        JSValue internal_core;
        JSValue internal_message_pipe;
        JSValue dispatch_error_func;
        JSValue clone_write_func;
        JSValue clone_read_func;
        JSValue create_transferred_func;
        JSValue wasm_funcref_to_js_func;
        JSValue wasm_funcref_from_js_func;
        JSAtom symbol_iterator;
    } builtins;
    /* Absolute paths of the --preload modules, NULL-terminated. Inherited by Workers. */
    char **preloads;
    /* The import map the program was started with (--import-map or app.json): its JSON text and
     * the absolute directory of its relative paths, NULL-terminated. Inherited by Workers. */
    char **import_map;
    /* An object that maps a path to the name of the module it stands for: a symbolic link to the
     * real path, the real path of compiled code to its own name, and each name to itself. An
     * entry can outlive its module, or be for one that failed to load. */
    JSValue module_names;
    /* For the files that were imported by a relative name: the directory it started from. They
     * may import compiled code that has a relative name. */
    JSValue module_dirs;
    /* What the imports gave that could mean another module later. The keys consist of the name of
     * the importer and a path. */
    JSValue module_imports;
    /* Where the relative imports of code without a file start from: see tjs__capture_eval_dir().
     * NULL if the program is a file, or if this directory can't be part of a module name. */
    char *eval_dir;
    /* The same for relative paths that come from the import map: where it was set. */
    char *import_map_dir;
    struct list_head pending_rejections;
    /* Self-pins of all active native handles (TJSHandlePin), so teardown can
     * drop them and let the final GC collect and close the handles. */
    struct list_head handle_pins;
    /* Pin counts of the ArrayBuffers native requests are using (TJSBufferRef). */
    TJSBufPin *buf_pins;
    JSClassID class_ids[TJS_CLASS__COUNT];
};

static inline bool tjs__has_uncaught_error(TJSRuntime *qrt) {
    return !JS_IsUninitialized(qrt->uncaught_error);
}

/* False once the runtime has stopped. Native code still gets called back after that:
 * TJS_Stop only takes effect on the next loop iteration, and TJS_FreeRuntime waits for
 * the requests in flight. As in Node.js, none of it may run JS any more. */
static inline bool tjs__can_run_js(TJSRuntime *qrt) {
    return !qrt->tearing_down && !tjs__has_uncaught_error(qrt) && !atomic_load(&qrt->terminating);
}

/* Whether a callback may call into JS. Every one that does must check this first;
 * tjs_call_handler does it. After self.close() only the callback that is already
 * running goes on, with the handlers nested in it and its microtasks. */
static inline bool tjs__can_run_callback(TJSRuntime *qrt) {
    return tjs__can_run_js(qrt) && !(qrt->closing && qrt->callback_depth == 0);
}

static inline JSClassID tjs__class_id(JSContext *ctx, TJSClass c) {
    return ((TJSRuntime *) JS_GetContextOpaque(ctx))->class_ids[c];
}

static inline JSClassID tjs__class_id_rt(JSRuntime *rt, TJSClass c) {
    return ((TJSRuntime *) JS_GetRuntimeOpaque(rt))->class_ids[c];
}

/* Allocate (in this runtime) and register a native class. Idempotent per runtime.
 * Returns -1 with an exception pending on failure. */
int tjs__class_register(JSContext *ctx, TJSClass c, const JSClassDef *def);

/* Pin/unpin a native handle's JS wrapper for the duration of an async op, and
 * register/deregister the pin so teardown can release it. Idempotent: pinning an
 * already-pinned handle or unpinning an idle one is a no-op. */
void tjs__handle_pin(JSContext *ctx, TJSHandlePin *pin, JSValue obj);
void tjs__handle_unpin(JSContext *ctx, TJSHandlePin *pin);
/* Count one in-flight request; the first one pins `obj` (borrowed). Call only
 * once libuv has accepted the request. An undefined `obj` only counts. */
void tjs__req_pin_acquire(JSContext *ctx, TJSReqPin *rp, JSValue obj);
/* Release one request; the last one unpins, which may finalize the wrapper, so
 * it must be the last thing the request's callback does. */
void tjs__req_pin_release(JSContext *ctx, TJSReqPin *rp);
/* Teardown, before the lws context is destroyed: run each registered pin's
 * `detach` hook (no-op for pins without one) so lws-backed wrappers stop
 * dispatching to JS before their close callbacks fire. */
void tjs__detach_handles(TJSRuntime *qrt);
/* Teardown: drop every registered self-pin so the objects become collectable. */
void tjs__release_pins(TJSRuntime *qrt);
void tjs__free_buf_pins(TJSRuntime *qrt);

void tjs__mod_channel_init(JSContext *ctx, JSValue ns);

/* Worker main-channel bridge (mod_channel.c): a MessageChannel whose two sides
 * are owned by different threads' loops. The parent creates the two mailboxes
 * (each with one reserved ref), wraps a side on each loop with a port, and drops
 * both reserved refs once the ports exist. */
typedef struct TJSMailbox TJSMailbox;
bool tjs__channel_mailbox_pair(TJSMailbox **a, TJSMailbox **b);
JSValue tjs__channel_port_new(JSContext *ctx, TJSMailbox *rx, TJSMailbox *tx);
void tjs__channel_mailbox_unref(TJSMailbox *mb);
void tjs__channel_port_close(JSRuntime *rt, JSValue port_handle);
void tjs__channel_port_flush(JSRuntime *rt, JSValue port_handle);
void tjs__channel_port_unref(JSRuntime *rt, JSValue port_handle);
bool tjs__channel_ref_pending(uv_loop_t *loop);
bool tjs__channel_port_post_error(JSContext *ctx, JSValue port_handle, JSValueConst error_obj);

void tjs__mod_clone_init(JSContext *ctx, JSValue ns);
void tjs__mod_dns_init(JSContext *ctx, JSValue ns);
void tjs__mod_engine_init(JSContext *ctx, JSValue ns);
void tjs__mod_error_init(JSContext *ctx, JSValue ns);
void tjs__mod_ffi_init(JSContext *ctx, JSValue ns);
void tjs__mod_fs_init(JSContext *ctx, JSValue ns);
void tjs__mod_fswatch_init(JSContext *ctx, JSValue ns);
void tjs__mod_hashing_init(JSContext *ctx, JSValue ns);
void tjs__mod_httpclient_init(JSContext *ctx, JSValue ns);
void tjs__mod_miniz_init(JSContext *ctx, JSValue ns);
typedef struct TJSDecompressor TJSDecompressor;
TJSDecompressor *tjs__decompressor_create(JSContext *ctx, const char *format, bool members);
int tjs__decompressor_decompress(TJSDecompressor *d, const uint8_t *in, size_t in_len, TBuf *out);
void tjs__decompressor_destroy(TJSDecompressor *d, JSRuntime *rt);
void tjs__mod_os_init(JSContext *ctx, JSValue ns);
void tjs__mod_process_init(JSContext *ctx, JSValue ns);
void tjs__mod_signals_init(JSContext *ctx, JSValue ns);
#ifdef TJS_HAVE_SQLITE
void tjs__mod_sqlite3_init(JSContext *ctx, JSValue ns);
#endif
void tjs__mod_streams_init(JSContext *ctx, JSValue ns);
void tjs__mod_tls_init(JSContext *ctx, JSValue ns);
void tjs__mod_tls_cleanup(TJSRuntime *qrt);
void tjs__mod_sys_init(JSContext *ctx, JSValue ns);
void tjs__mod_text_coding_init(JSContext *ctx, JSValue ns);
void tjs__mod_timers_init(JSContext *ctx, JSValue ns);
void tjs__mod_udp_init(JSContext *ctx, JSValue ns);
#ifdef TJS_HAVE_WASM
void tjs__mod_wasm_init(JSContext *ctx, JSValue ns);
void tjs__wasm_global_init(void);
void tjs__wasm_state_free(TJSRuntime *qrt);
#endif
void tjs__mod_worker_init(JSContext *ctx, JSValue ns);
void tjs__webcrypto_init(JSContext *ctx, JSValue ns);
void tjs__mod_ws_init(JSContext *ctx, JSValue ns);
void tjs__mod_httpserver_init(JSContext *ctx, JSValue ns);
void tjs__mod_url_init(JSContext *ctx, JSValue ns);
#ifndef _WIN32
void tjs__mod_posix_socket_init(JSContext *ctx, JSValue ns);
#endif

JSValue tjs_new_error(JSContext *ctx, int err);
JSValue tjs_throw_errno(JSContext *ctx, int err);

JSValue tjs_new_pipe(JSContext *ctx);
uv_stream_t *tjs_pipe_get_stream(JSContext *ctx, JSValue obj);

/* Run the pending microtasks, unless a callback or a microtask is still running: they
 * come after it then. Must follow every callback; tjs_call_handler does it. */
void tjs__drain_microtasks(JSContext *ctx);
/* Report the promises that are still rejected without a handler. Must follow every
 * callback, as in Node.js: the next one may already be due, and it could hide the
 * error by calling tjs.exit(0). tjs_call_handler does it. */
void tjs__check_rejections(JSContext *ctx);
/* Both of the above. A libuv callback that settles a promise but calls no handler
 * must end with this. */
void tjs__execute_jobs(JSContext *ctx);

/* Forward an uncaught error from a worker to its parent so the parent's Worker
 * 'error' handler fires. No-op on the main runtime or if the worker has no pipe. */
void tjs__worker_post_error(JSContext *ctx, JSValueConst error);
/* Set in_c_call, and return what it was. Look at `terminating` afterwards, not before: see
 * worker_wait(). */
bool tjs__set_in_c_call(TJSRuntime *qrt, bool in_call);
/* For C code that can take long: call these before and after it. Both return false, with an
 * exception that JS can't catch, if this worker is being terminated. Leave the code out if the
 * first one does. No JS may run in between, unless in_c_call is false meanwhile.
 *
 * `db` is the SQLite connection whose query to interrupt then, or NULL. Until the second one
 * returns, nothing may close it. */
bool tjs__begin_c_call(JSContext *ctx, struct sqlite3 *db);
bool tjs__end_c_call(JSContext *ctx);
/* Take the pending exception as an uncaught error: fire an 'error' event for it. JS goes
 * on if a listener cancels that. Otherwise report it to the parent if this is a worker,
 * then stop the runtime, which dumps it to stderr. Runs JS, so callback_depth must be
 * above 0. */
void tjs__handle_uncaught(JSContext *ctx);
/* Maps the part after `neko:` to the registered `tjs:` module name. Returns NULL
 * if there is no such module or it is internal. */
const char *tjs__find_public_builtin(const char *name);
JSModuleDef *tjs__load_builtin(JSContext *ctx, const char *name);
int tjs__load_file(JSContext *ctx, TBuf *dbuf, const char *filename);
char **tjs__strv_dup(JSContext *ctx, char **strv);
void tjs__strv_free(JSContext *ctx, char **strv);
int tjs_module_attr_checker(JSContext *ctx, void *opaque, JSValueConst attributes);
JSModuleDef *tjs_module_loader(JSContext *ctx, const char *module_name, void *opaque, JSValueConst attributes);
char *tjs_module_normalizer(JSContext *ctx, const char *base_name, const char *name, void *opaque);
bool tjs__is_builtin_module(const char *name);
void tjs__normalize_module_name(char *name);
char *tjs__resolve_module_links(JSContext *ctx, const char *base_name, char *name, const char *dir);
void tjs__add_compiled_module(JSContext *ctx, JSValueConst obj);
JSValue tjs__real_module_name(JSContext *ctx, JSValue this_val, int argc, JSValue *argv);
char *tjs__current_module_dir(JSContext *ctx);
JSValue tjs__capture_eval_dir(JSContext *ctx, JSValue this_val, int argc, JSValue *argv);
bool tjs__is_file_url(const char *s);
char *tjs__http_url_normalize(const char *url, const char *base);
bool tjs__http_url_is_downgrade(const char *from, const char *to);
/* Convert a file:// URL into a native path. Returns a js_malloc'd string, or
 * NULL with a pending TypeError if the URL can't be mapped to a local path. */
char *tjs__file_url_to_path(JSContext *ctx, const char *url);

int js_module_set_import_meta(JSContext *ctx, JSValue func_val, bool use_realpath, bool is_main);

JSValue tjs__get_args(JSContext *ctx);

/* On success `result`, if given, receives the value of the evaluation: a promise for a module. */
int tjs__eval_bytecode(JSContext *ctx, const uint8_t *buf, size_t buf_len, bool check_promise, JSValue *result);

void tjs__destroy_timers(TJSRuntime *qrt);

void *tjs__sab_alloc(void *opaque, size_t size);
void tjs__sab_free(void *opaque, void *ptr);
void tjs__sab_dup(void *opaque, void *ptr);
void tjs__sab_tab_free(JSContext *ctx, JSSABTab *sab_tab);

/* Without JS_WRITE_OBJ_BYTECODE, which is for saving code: it also changes how
 * frozen arrays and symbol keys are written. */
#define TJS__CLONE_WRITE_FLAGS (JS_WRITE_OBJ_SAB | JS_WRITE_OBJ_REFERENCE | JS_WRITE_OBJ_HOST)
#define TJS__CLONE_READ_FLAGS  (JS_READ_OBJ_SAB | JS_READ_OBJ_REFERENCE | JS_READ_OBJ_HOST)

extern const lws_plugin_evlib_t tjs_lws_evlib;
/* As lws_vhost_destroy(), but leaves the connections open that keep() returns true for, of which there has to be
 * one. The vhost is gone once they are. */
void tjs__lws_vhost_destroy_except(struct lws_context *cx,
                                   struct lws_vhost *vh,
                                   bool (*keep)(void *opaque, struct lws *wsi),
                                   void *opaque);

struct lws_context *tjs__lws_get_context(JSContext *ctx);
void tjs__lws_setup(void);
void tjs__lws_init_log_cx(TJSRuntime *qrt);
/* PEM of the CA certificates to trust by default. *len includes the trailing NUL. */
const void *tjs__get_ca_certs(TJSRuntime *qrt, unsigned int *len);
/* Called with each CA that a user or an administrator installed in the system and that the system
 * trusts for TLS servers. Unless any_issuer is set, it is only trusted if it is self-signed. */
typedef void (*tjs__system_ca_cb)(void *opaque, const uint8_t *der, size_t len, bool any_issuer);
void tjs__system_ca_each(tjs__system_ca_cb cb, void *opaque);
void tjs__lws_keepalive_init(TJSRuntime *qrt);
#ifdef _WIN32
void tjs__mbedtls_threading_init(void);
#endif
void tjs__lws_conn_ref(JSContext *ctx);
void tjs__lws_conn_unref(JSContext *ctx);
struct lws_vhost *tjs__lws_select_vhost(JSContext *ctx, const char *scheme, const char *hostname, int port);
int tjs__lws_load_http(TJSRuntime *qrt, TBuf *dbuf, const char *url);
lws_parse_uri_t *tjs__lws_parse_url(const char *url);
void tjs__lws_format_host(char *buf, size_t buflen, const char *scheme, const char *host, int port);
char *tjs__lws_request_path(const char *url);
/* What LWS_CALLBACK_CLIENT_HANDSHAKE_HEADER_LEN wants for a header besides its name and value. */
#define TJS_LWS_HEADER_OVERHEAD 8

uv_loop_t *TJS_GetLoop(TJSRuntime *qrt);
/* Stop a worker runtime, from any thread, aborting the JS it is running (unlike
 * TJS_Stop, which waits for the running JS to return to the loop). */
void tjs__runtime_terminate(TJSRuntime *qrt);
/* For a system call that can wait: call these before and after it, so that terminate()
 * interrupts it. Both return false if this worker is being terminated: nothing would interrupt
 * the call then, so leave it out if the first one does. */
bool tjs__begin_blocking_op(TJSRuntime *qrt);
bool tjs__end_blocking_op(TJSRuntime *qrt);
/* What tjs.exit() does. In a worker only the worker ends, and this returns: as in Node.js, not
 * even a `finally` block that is waiting may run any more, so the caller has to throw what
 * JS_PollInterrupts() does. */
void tjs__runtime_exit(TJSRuntime *qrt, int status);
TJSRuntime *TJS_NewRuntimeWorker(void);
TJSRuntime *TJS_NewRuntimeInternal(bool is_worker, TJSRunOptions *options);
JSValue TJS_EvalScript(JSContext *ctx, const char *filename);
JSValue TJS_EvalModule(JSContext *ctx, const char *filename, bool is_main);
JSValue TJS_EvalModuleContent(JSContext *ctx,
                              const char *filename,
                              bool is_main,
                              bool use_realpath,
                              const char *content,
                              size_t len);

#endif
