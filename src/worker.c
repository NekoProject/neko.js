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

#ifndef _WIN32
#include <pthread.h>
#include <signal.h>
#endif
#include <string.h>

#ifdef TJS_HAVE_SQLITE
#include <sqlite3.h>
#endif


extern const uint8_t tjs__worker_bootstrap[];
extern const uint32_t tjs__worker_bootstrap_size;

/* Distill a thrown value, which may be any JS value, to a structured-clonable
 * {message, name, stack, cause}. The last three only if it has them. */
static JSValue worker_error_to_obj(JSContext *ctx, JSValueConst error, int depth) {
    JSValue obj = JS_NewObject(ctx);
    if (JS_IsException(obj)) {
        return obj;
    }

    bool has_props = !JS_IsUndefined(error) && !JS_IsNull(error);

    JSValue message = has_props ? JS_GetPropertyStr(ctx, error, "message") : JS_UNDEFINED;
    if (!JS_IsString(message)) {
        JS_FreeValue(ctx, message);
        message = JS_ToString(ctx, error);
        if (JS_IsException(message)) {
            message = JS_NewString(ctx, "[exception]");
        }
    }
    JS_SetPropertyStr(ctx, obj, "message", message);

    if (has_props) {
        static const char *const names[] = { "name", "stack" };
        for (size_t i = 0; i < countof(names); i++) {
            JSValue value = JS_GetPropertyStr(ctx, error, names[i]);
            if (JS_IsString(value)) {
                JS_SetPropertyStr(ctx, obj, names[i], value);
            } else {
                JS_FreeValue(ctx, value);
            }
        }
    }

    /* As deep as tjs_dump_error1() goes. */
    if (JS_IsError(error) && depth < 10) {
        JSValue cause = JS_GetPropertyStr(ctx, error, "cause");
        if (!JS_IsUndefined(cause) && !JS_IsException(cause)) {
            JS_SetPropertyStr(ctx, obj, "cause", worker_error_to_obj(ctx, cause, depth + 1));
        }
        JS_FreeValue(ctx, cause);
    }

    return obj;
}

/* Report an uncaught worker error to the parent over the worker's message
 * channel (surfaces as Worker.onerror). */
void tjs__worker_post_error(JSContext *ctx, JSValueConst error) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    if (!qrt->is_worker) {
        return;
    }

    /* Cleared at the start of teardown, so this also short-circuits shutdown. */
    JSValue pipe = qrt->builtins.internal_message_pipe;
    if (JS_IsUndefined(pipe)) {
        return;
    }

    /* The parent is terminating us: it no longer wants to hear about errors. */
    if (atomic_load(&qrt->terminating)) {
        return;
    }

    JSValue obj = worker_error_to_obj(ctx, error, 0);
    if (!JS_IsException(obj)) {
        qrt->error_posted = tjs__channel_port_post_error(ctx, pipe, obj);
        JS_FreeValue(ctx, obj);
    }

    /* A getter of the error may have thrown. */
    JS_FreeValue(ctx, JS_GetException(ctx));
}

typedef struct {
    /* With its length, because the worker refuses one with a null byte. As in Node.js, that is an
     * 'error' event, the same as for a file that is missing. */
    const char *specifier;
    size_t specifier_len;
    const char *source;
    /* Borrowed from the parent runtime; valid until the worker posts sem. */
    const char *cookie_jar_path;
    const char *ca_bundle_path;
    char **extra_ca_certs;
    bool use_system_ca;
    char **preloads;
    char **import_map;
    TJSMailbox *rx; /* worker's receive side */
    TJSMailbox *tx; /* worker's send side */
    uv_sem_t *sem;
    TJSRuntime *wrt;
    uv_async_t *exit_async; /* parent's, signalled when the worker's loop ends */
} worker_data_t;

typedef struct {
    JSContext *realm; /* parent context, owned reference */
    uv_thread_t tid;
    JSValue msg_port; /* parent-side MessagePort handle (native mod_channel port) */
    TJSRuntime *wrt;
    /* Pins the wrapper while the worker runs: the only path back to it is the
     * msg_port -> deliver_fn -> Worker cycle, which the GC would otherwise
     * collect (stopping a live worker) once JS can no longer reach it. */
    TJSHandlePin pin;
    uv_async_t exit_async;
} TJSWorker;

static JSValue worker_eval(JSContext *ctx, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);
    const char *specifier;
    JSValue ret;

    JS_SetPropertyStr(ctx, qrt->builtins.internal_core, "entryName", JS_DupValue(ctx, argv[0]));

    specifier = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!specifier) {
        goto error;
    }

    if (!JS_IsUndefined(argv[1])) {
        size_t len;
        const char *source = JS_ToCStringLen(ctx, &len, argv[1]);
        ret = TJS_EvalModuleContent(ctx, specifier, false, false, source, len);
        JS_FreeCString(ctx, source);
    } else {
        ret = TJS_EvalModule(ctx, specifier, false);
    }
    JS_FreeCString(ctx, specifier);

    /* A promise of its own, like each import() gets: if a preload or the program imports this module
     * too, it may handle the rejection, but the parent still has to hear of the error. */
    if (!JS_IsException(ret)) {
        JSValue promise = ret;
        ret = JS_PromiseThen(ctx, promise, JS_UNDEFINED, JS_UNDEFINED);
        JS_FreeValue(ctx, promise);
    }

    if (JS_IsException(ret)) {
        goto error;
    }

    JS_FreeValue(ctx, qrt->entry_promise);
    qrt->entry_promise = ret;

    return JS_UNDEFINED;

error:
    tjs__handle_uncaught(ctx);

    /* A listener of a preload may have handled it, but there is no program to go on with. */
    qrt->closing = true;
    TJS_Stop(qrt);

    return JS_UNDEFINED;
}

static JSValue worker_eval_after_preloads(JSContext *ctx,
                                          JSValue this_val,
                                          int argc,
                                          JSValue *argv,
                                          int magic,
                                          JSValue *data) {
    return worker_eval(ctx, 2, data);
}

/* A preload may use top-level await, so the entry module is evaluated from
 * workerRunPreloads once every preload has finished. If one fails, the rejection
 * goes unhandled, reaches the parent as Worker.onerror and the entry never runs. */
static JSValue worker_preload_and_eval(JSContext *ctx, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    JSValue preloads = JS_NewArray(ctx);
    for (uint32_t i = 0; qrt->preloads[i]; i++) {
        JS_SetPropertyUint32(ctx, preloads, i, JS_NewString(ctx, qrt->preloads[i]));
    }

    JSValue args[2] = { preloads, JS_NewCFunctionData(ctx, worker_eval_after_preloads, 0, 0, 2, argv) };
    JSValue run = JS_GetPropertyStr(ctx, qrt->builtins.internal_core, "workerRunPreloads");
    /* Until the entry module is evaluated. */
    qrt->entry_promise = JS_Call(ctx, run, JS_UNDEFINED, 2, args);

    JS_FreeValue(ctx, run);
    JS_FreeValue(ctx, args[1]);
    JS_FreeValue(ctx, args[0]);

    return JS_UNDEFINED;
}

static void worker_init_import_map(JSContext *ctx, char **import_map) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    JSValue args[2] = { JS_NewString(ctx, import_map[0]), JS_NewString(ctx, import_map[1]) };
    JSValue init = JS_GetPropertyStr(ctx, qrt->builtins.internal_core, "initImportMap");
    JSValue ret = JS_Call(ctx, init, JS_UNDEFINED, 2, args);
    CHECK_EQ(JS_IsException(ret), 0);

    JS_FreeValue(ctx, ret);
    JS_FreeValue(ctx, init);
    JS_FreeValue(ctx, args[1]);
    JS_FreeValue(ctx, args[0]);
}

#ifndef _WIN32
/* One that programs can't listen to, because libuv's handler has SA_RESTART: tjs_signal_map in
 * utils.c doesn't have it. QEMU doesn't support the last real-time signals. */
#ifdef __APPLE__
#define TJS__INTERRUPT_SIGNAL SIGEMT
#else
#define TJS__INTERRUPT_SIGNAL (SIGRTMIN + 10)
#endif

static void worker_interrupt_handler(int signum) {
}

static void worker_interrupt_init(void) {
    /* Without SA_RESTART, so that the calls fail with EINTR. */
    struct sigaction sa = { .sa_handler = worker_interrupt_handler };
    sigemptyset(&sa.sa_mask);
    CHECK_EQ(sigaction(TJS__INTERRUPT_SIGNAL, &sa, NULL), 0);
}

/* A process inherits the blocked signals of the program that started it. */
static void worker_unblock_interrupts(void) {
    sigset_t set;
    sigemptyset(&set);
    sigaddset(&set, TJS__INTERRUPT_SIGNAL);
    CHECK_EQ(pthread_sigmask(SIG_UNBLOCK, &set, NULL), 0);
}
#endif

/* For the end of any worker, which is rare enough to share one lock. Not part of the runtime,
 * because either thread may be the one that frees it. */
static uv_once_t worker_once = UV_ONCE_INIT;
static uv_mutex_t worker_lock;
static uv_cond_t worker_cond;
static unsigned int workers_detached;

static void worker_global_init(void) {
    CHECK_EQ(uv_mutex_init(&worker_lock), 0);
    CHECK_EQ(uv_cond_init(&worker_cond), 0);
}

bool tjs__set_in_c_call(TJSRuntime *qrt, bool in_call) {
    bool before = atomic_exchange(&qrt->in_c_call, in_call);

    /* A callback of the C function has just stopped, and the parent waited for that. */
    if (in_call && atomic_load(&qrt->terminating)) {
        uv_mutex_lock(&worker_lock);
        uv_cond_broadcast(&worker_cond);
        uv_mutex_unlock(&worker_lock);
    }

    return before;
}

bool tjs__begin_c_call(JSContext *ctx, struct sqlite3 *db) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);

    qrt->c_call_db = db;
    tjs__set_in_c_call(qrt, true);

    if (atomic_load(&qrt->terminating)) {
        return tjs__end_c_call(ctx);
    }

    return true;
}

bool tjs__end_c_call(JSContext *ctx) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);

    tjs__set_in_c_call(qrt, false);

    bool terminating = atomic_load(&qrt->terminating);
    if (terminating) {
        /* worker_wait() may just be interrupting the query. */
        uv_mutex_lock(&worker_lock);
        uv_mutex_unlock(&worker_lock);
    }
    qrt->c_call_db = NULL;

    /* Without the poll, JS goes on for a while. */
    return !terminating || !JS_PollInterrupts(ctx);
}

void TJS_WaitForWorkers(void) {
    uv_once(&worker_once, worker_global_init);
    uv_mutex_lock(&worker_lock);
    while (workers_detached > 0) {
        uv_cond_wait(&worker_cond, &worker_lock);
    }
    uv_mutex_unlock(&worker_lock);
}

/* This is what the worker runs */
static void worker_entry(void *arg) {
    worker_data_t *wd = arg;

#ifndef _WIN32
    worker_unblock_interrupts();
#endif

    TJSRuntime *wrt = TJS_NewRuntimeWorker();
    CHECK_NOT_NULL(wrt);
    JSContext *ctx = TJS_GetJSContext(wrt);

    /* Inherit the parent's lws config; TJS_FreeRuntime frees these with js_free. */
    if (wd->cookie_jar_path) {
        wrt->lws.cookie_jar_path = js_strdup(ctx, wd->cookie_jar_path);
        CHECK_NOT_NULL(wrt->lws.cookie_jar_path);
    }
    if (wd->ca_bundle_path) {
        wrt->lws.ca_bundle_path = js_strdup(ctx, wd->ca_bundle_path);
        CHECK_NOT_NULL(wrt->lws.ca_bundle_path);
    }
    if (wd->extra_ca_certs) {
        wrt->lws.extra_ca_certs = tjs__strv_dup(ctx, wd->extra_ca_certs);
    }
    wrt->lws.use_system_ca = wd->use_system_ca;

    /* Inherit the parent's preloads, also for any Worker this one starts. */
    if (wd->preloads) {
        wrt->preloads = tjs__strv_dup(ctx, wd->preloads);
    }

    if (wd->import_map) {
        worker_init_import_map(ctx, wd->import_map);
    }

    /* Wrap the worker's side of the channel and expose it to the bootstrap. */
    JSValue message_pipe = tjs__channel_port_new(ctx, wd->rx, wd->tx);
    CHECK_EQ(JS_IsException(message_pipe), 0);
    JS_FreeValue(ctx, wrt->builtins.internal_message_pipe);
    wrt->builtins.internal_message_pipe = message_pipe;

    CHECK_EQ(tjs__eval_bytecode(ctx, tjs__worker_bootstrap, tjs__worker_bootstrap_size, true, NULL), 0);

    /* Load and eval the specifier when the loop runs. */
    JSValue specifier = JS_NewStringLen(ctx, wd->specifier, wd->specifier_len);
    JSValue source = wd->source ? JS_NewString(ctx, wd->source) : JS_UNDEFINED;
    JSValue args[2] = { specifier, source };

    CHECK_EQ(JS_EnqueueJob(ctx, wrt->preloads ? worker_preload_and_eval : worker_eval, 2, (JSValue *) &args), 0);

    JS_FreeValue(ctx, source);
    JS_FreeValue(ctx, specifier);

    /* Notify the caller we are setup. wd lives on the caller's stack and is gone
     * once the semaphore is posted. */
    uv_async_t *exit_async = wd->exit_async;
    wd->wrt = wrt;
    uv_sem_post(wd->sem);
    wd = NULL;

    TJS_Run(wrt);

    /* Usually the parent frees the runtime (terminate()/finalizer/exit callback),
     * after joining this thread, so it never dereferences a freed runtime — a
     * worker can stop its own loop (self.close(), an uncaught error) before the
     * parent calls terminate(). This send is then the thread's last access to
     * parent state: the parent joins this thread before it closes exit_async or
     * frees the worker.
     *
     * If the parent has detached this thread (see worker_wait), exit_async may be
     * gone, and nobody else frees the runtime. */
    uv_mutex_lock(&worker_lock);
    wrt->worker_ended = true;
    bool detached = wrt->worker_detached;
    if (!detached) {
        uv_async_send(exit_async);
    }
    uv_cond_broadcast(&worker_cond);
    uv_mutex_unlock(&worker_lock);

    if (detached) {
        TJS_FreeRuntime(wrt);
        uv_mutex_lock(&worker_lock);
        workers_detached--;
        uv_cond_broadcast(&worker_cond);
        uv_mutex_unlock(&worker_lock);
    }
}

bool tjs__begin_blocking_op(TJSRuntime *qrt) {
    /* In this order: worker_reap() sets `terminating` first and then looks at in_blocking_op,
     * so at least one of the two threads notices the other. */
    atomic_store(&qrt->in_blocking_op, true);
    return !atomic_load(&qrt->terminating);
}

bool tjs__end_blocking_op(TJSRuntime *qrt) {
    atomic_store(&qrt->in_blocking_op, false);
    return !atomic_load(&qrt->terminating);
}

/* Interrupt the system call that a terminated worker is waiting in. */
static void worker_interrupt(TJSWorker *w) {
    /* More than once, because the thread may not have reached the system call yet. */
    while (atomic_load(&w->wrt->in_blocking_op)) {
#ifdef _WIN32
        CancelSynchronousIo(w->tid);
#else
        static uv_once_t once = UV_ONCE_INIT;
        uv_once(&once, worker_interrupt_init);
        pthread_kill(w->tid, TJS__INTERRUPT_SIGNAL);
#endif
        uv_sleep(1);
    }
}

/* For the C code that a worker is in, in ns. Most of it returns sooner, so that the worker has
 * stopped and closed its files by the time that terminate() returns, as if it ran JS. */
#define TJS__C_CALL_GRACE (20 * 1000000ull)

/* Wait until the worker's loop has ended. Returns false if its thread is in C code that takes
 * too long: it frees the runtime itself then, and JS has stopped for good.
 *
 * That is certain because `terminating` is set before this looks at in_c_call, and the
 * worker's thread looks at `terminating` after it has set in_c_call. So at least one of them
 * notices the other. */
static bool worker_wait(TJSWorker *w) {
    uint64_t deadline = uv_hrtime() + TJS__C_CALL_GRACE;

    uv_mutex_lock(&worker_lock);
    while (!w->wrt->worker_ended) {
        if (!atomic_load(&w->wrt->in_c_call)) {
            uv_cond_wait(&worker_cond, &worker_lock);
            continue;
        }
        uint64_t now = uv_hrtime();
        if (now >= deadline) {
            w->wrt->worker_detached = true;
            workers_detached++;
            break;
        }
        uint64_t timeout = deadline - now;
#ifdef TJS_HAVE_SQLITE
        if (w->wrt->c_call_db) {
            /* More than once, because it has no effect on a query that has not started yet. */
            sqlite3_interrupt(w->wrt->c_call_db);
            timeout = timeout < 1000000 ? timeout : 1000000;
        }
#endif
        uv_cond_timedwait(&worker_cond, &worker_lock, timeout);
    }
    bool ended = w->wrt->worker_ended;
    uv_mutex_unlock(&worker_lock);

    return ended;
}

/* Stop the worker (if still running), wait for its thread to finish and free its
 * runtime. If C code keeps the thread busy, leave both of that to the thread:
 * see worker_wait(). Until then the parent owns the runtime, so this is safe whether
 * the worker is still running or has already stopped itself. */
static void worker_reap(TJSWorker *w) {
    if (w->wrt) {
        /* Aborts JS and WebAssembly code that never returns to the worker's loop (a busy
         * loop, Atomics.wait). */
        tjs__runtime_terminate(w->wrt);
        worker_interrupt(w);
        if (worker_wait(w)) {
            CHECK_EQ(uv_thread_join(&w->tid), 0);
            TJS_FreeRuntime(w->wrt);
        } else {
            CHECK_EQ(uv_thread_detach(&w->tid), 0);
        }
        w->wrt = NULL;
    }
}

/* Reap the worker, then disentangle the parent side so the parent loop can exit. */
static void tjs_worker_shutdown(TJSWorker *w) {
    worker_reap(w);
    tjs__channel_port_close(JS_GetRuntime(w->realm), w->msg_port);
}

/* The worker's loop ended on its own (self.close(), an uncaught error, a failed
 * load). Reap it, deliver what it posted before stopping, and stop keeping the
 * parent alive. The port stays live so a later postMessage() is dropped (the
 * worker side is closed) rather than throwing. */
static void worker_exit_cb(uv_async_t *handle) {
    TJSWorker *w = handle->data;

    /* Unpinned means terminate() or teardown already shut the worker down. */
    if (JS_IsUndefined(w->pin.obj)) {
        return;
    }

    if (w->wrt) {
        worker_reap(w);
        /* An open BroadcastChannel doesn't keep the main program running, and the loop may have
         * passed it before the last message arrived. It has arrived now, so go on once the
         * loop has looked at all channels again. */
        uv_async_send(&w->exit_async);
        return;
    }

    /* The flush runs JS that may call terminate() (dropping the pin); hold the
     * wrapper, and so w->msg_port, until we are done. */
    JSContext *ctx = w->realm;
    JSRuntime *rt = JS_GetRuntime(ctx);
    JSValue obj = JS_DupValue(ctx, w->pin.obj);

    tjs__channel_port_flush(rt, w->msg_port);
    tjs__channel_port_unref(rt, w->msg_port);
    tjs__handle_unpin(ctx, &w->pin);

    /* May finalize the wrapper; touch nothing after it. */
    JS_FreeValueRT(rt, obj);
}

static void worker_exit_close_cb(uv_handle_t *handle) {
    tjs__free(handle->data);
}

/* Teardown of the parent runtime: shut the worker down without running JS. The
 * pin is released by tjs__release_pins, and the finalizer frees the worker. */
static void worker_pin_detach(TJSHandlePin *pin) {
    tjs_worker_shutdown(list_entry(pin, TJSWorker, pin));
}

static void tjs_worker_finalizer(JSRuntime *rt, JSValue val) {
    TJSWorker *w = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WORKER));
    if (w) {
        /* A pinned worker holds a ref to itself, so it can't be finalized until
         * the pin is released (terminate(), exit, or teardown). */
        CHECK(JS_IsUndefined(w->pin.obj));
        /* Shutdown joins the worker thread or detaches it, and a detached one doesn't
         * use exit_async. So once it returns nothing else can touch *w; it is freed
         * once exit_async is closed. */
        tjs_worker_shutdown(w);
        JS_FreeValueRT(rt, w->msg_port);
        JS_FreeContext(w->realm);
        uv_close((uv_handle_t *) &w->exit_async, worker_exit_close_cb);
    }
}

static void tjs_worker_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSWorker *w = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WORKER));
    if (w) {
        JS_MarkValue(rt, w->msg_port, mark_func);
        mark_func(rt, (JSGCObjectHeader *) w->realm);
    }
}

static JSClassDef tjs_worker_class = {
    "Worker",
    .finalizer = tjs_worker_finalizer,
    .gc_mark = tjs_worker_mark,
};

static TJSWorker *tjs_worker_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_WORKER));
}

/* Create the Worker object and wrap the parent side of the channel (rx, tx). On
 * failure the mailboxes keep their reserved refs and are reclaimed by the
 * caller's tjs__channel_mailbox_unref. */
static JSValue tjs_new_worker(JSContext *ctx, TJSMailbox *rx, TJSMailbox *tx) {
    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_WORKER));
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSWorker *w = tjs__mallocz(sizeof(*w));
    if (!w) {
        JS_FreeValue(ctx, obj);
        return JS_ThrowOutOfMemory(ctx);
    }

    w->pin.obj = JS_UNDEFINED;
    w->pin.detach = worker_pin_detach;
    w->msg_port = tjs__channel_port_new(ctx, rx, tx);
    if (JS_IsException(w->msg_port)) {
        JS_FreeValue(ctx, obj);
        tjs__free(w);
        return JS_EXCEPTION;
    }

    /* Unref'd: the started parent port is what keeps the loop alive. */
    CHECK_EQ(uv_async_init(tjs_get_loop(ctx), &w->exit_async, worker_exit_cb), 0);
    w->exit_async.data = w;
    uv_unref((uv_handle_t *) &w->exit_async);

    w->realm = JS_DupContext(ctx);
    JS_SetOpaque(obj, w);
    return obj;
}

static JSValue tjs_worker_constructor(JSContext *ctx, JSValue new_target, int argc, JSValue *argv) {
    size_t specifier_len;
    const char *specifier = JS_ToCStringLen(ctx, &specifier_len, argv[0]);
    if (!specifier) {
        return JS_EXCEPTION;
    }

    TJSMailbox *m0, *m1;
    if (!tjs__channel_mailbox_pair(&m0, &m1)) {
        JS_FreeCString(ctx, specifier);
        return JS_ThrowOutOfMemory(ctx);
    }

    JSValue obj = tjs_new_worker(ctx, m0, m1); /* parent side: receives on m0, sends to m1 */
    if (JS_IsException(obj)) {
        tjs__channel_mailbox_unref(m0);
        tjs__channel_mailbox_unref(m1);
        JS_FreeCString(ctx, specifier);
        return JS_EXCEPTION;
    }

    TJSWorker *w = tjs_worker_get(ctx, obj);

    /* We will wait for the worker to complete the creation of the VM. */
    uv_sem_t sem;
    CHECK_EQ(uv_sem_init(&sem, 0), 0);

    const char *source = JS_IsUndefined(argv[1]) ? NULL : JS_ToCString(ctx, argv[1]);

    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    worker_data_t worker_data = { .rx = m1, /* worker side: receives on m1, sends to m0 */
                                  .tx = m0,
                                  .specifier = specifier,
                                  .specifier_len = specifier_len,
                                  .source = source,
                                  .cookie_jar_path = qrt->lws.cookie_jar_path,
                                  .ca_bundle_path = qrt->lws.ca_bundle_path,
                                  .extra_ca_certs = qrt->lws.extra_ca_certs,
                                  .use_system_ca = qrt->lws.use_system_ca,
                                  .preloads = qrt->preloads,
                                  .import_map = qrt->import_map,
                                  .sem = &sem,
                                  .wrt = NULL,
                                  .exit_async = &w->exit_async };

    uv_once(&worker_once, worker_global_init);
    CHECK_EQ(uv_thread_create(&w->tid, worker_entry, (void *) &worker_data), 0);

    /* Wait for the worker to initialize. */
    uv_sem_wait(&sem);
    uv_sem_destroy(&sem);

    /* Both ports now hold their own mailbox refs; drop the reserved ones. */
    tjs__channel_mailbox_unref(m0);
    tjs__channel_mailbox_unref(m1);

    JS_FreeCString(ctx, specifier);
    JS_FreeCString(ctx, source);

    uv_update_time(tjs_get_loop(ctx));

    worker_data.sem = NULL;
    w->wrt = worker_data.wrt;
    CHECK_NOT_NULL(w->wrt);

    tjs__handle_pin(ctx, &w->pin, obj);

    return obj;
}

static JSValue tjs_worker_terminate(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWorker *w = tjs_worker_get(ctx, this_val);
    if (!w) {
        return JS_EXCEPTION;
    }
    /* Also after the worker stopped itself (already reaped), so the port is
     * closed and a later postMessage() throws, as before. */
    tjs_worker_shutdown(w);
    uv_update_time(tjs_get_loop(ctx));
    tjs__handle_unpin(ctx, &w->pin);
    return JS_UNDEFINED;
}

/* WorkerGlobalScope.close(): stop the calling worker's own runtime. */
static JSValue tjs_worker_self_close(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);
    qrt->closing = true;
    TJS_Stop(qrt);
    return JS_UNDEFINED;
}

static JSValue tjs_worker_get_msgpipe(JSContext *ctx, JSValue this_val) {
    TJSWorker *w = tjs_worker_get(ctx, this_val);
    if (!w) {
        return JS_EXCEPTION;
    }
    return JS_DupValue(ctx, w->msg_port);
}

static const JSCFunctionListEntry tjs_worker_proto_funcs[] = {
    TJS_CFUNC_DEF("terminate", 0, tjs_worker_terminate),
    TJS_CGETSET_DEF("messagePipe", tjs_worker_get_msgpipe, NULL),
};

void tjs__mod_worker_init(JSContext *ctx, JSValue ns) {
    JSValue proto, obj;

    /* Worker class */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_WORKER, &tjs_worker_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_worker_proto_funcs, countof(tjs_worker_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_WORKER), proto);

    /* Worker object */
    obj = JS_NewCFunction2(ctx, tjs_worker_constructor, "Worker", 2, JS_CFUNC_constructor, 0);
    JS_DefinePropertyValueStr(ctx, ns, "Worker", obj, JS_PROP_C_W_E);

    /* Backing for WorkerGlobalScope.close(), wired up by the worker bootstrap. */
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "workerClose",
                              JS_NewCFunction(ctx, tjs_worker_self_close, "workerClose", 0),
                              JS_PROP_C_W_E);
}
