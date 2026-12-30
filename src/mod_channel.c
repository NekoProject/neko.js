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

/*
 * In-process messaging core for MessageChannel / MessagePort / BroadcastChannel.
 *
 * txiki.js workers are OS threads sharing a single process address space, so
 * ports and broadcast channels are backed by heap-allocated, thread-safe
 * endpoints (allocated with the global tjs__malloc, never the per-runtime
 * js_malloc) rather than by sockets. Each active endpoint owns a uv_async_t on
 * its owning runtime's loop; posting from any thread appends a serialized
 * message to the destination's inbox and wakes that loop.
 *
 * A MessagePort is two halves: a `TJSMailbox` it receives from (its inbox) and a
 * ref to the peer's mailbox it sends to. The mailbox is a refcounted, lock-
 * protected object whose lifetime is decoupled from the port handle, so a sender
 * on another thread can safely append + wake without racing the receiver's
 * teardown (the handle owns thread-local resources — a uv_async_t and a JSValue
 * callback — that must die with its thread). Each mailbox is held by its owner
 * port and by the peer port; last ref frees it. There is no global lock and no
 * transfer registry: a transferred port rides inside the message as a pair of
 * mailbox refs and is reconstructed on the receiving thread.
 *
 * A mailbox also counts the refs that can post to it (`senders`): the peer port, or
 * the message that carries it, and a postMessage() in progress. However the peer goes
 * away (close(), garbage collection, the end of its Worker, a dropped message), it
 * gives up that ref. When none is left, the owner delivers what is still in the
 * mailbox, stops keeping its loop alive and fires 'close'.
 *
 * The Web API shape (EventTarget, MessageEvent, the MessagePort/MessageChannel/
 * BroadcastChannel classes) lives in JS under src/js/polyfills. This module only
 * provides the transport, cross-thread wakeups and structured-clone (de)serialization.
 *
 * Cross-thread memory discipline:
 *   - JS_WriteObject2 serializes in the sender ctx and returns a buffer it
 *     allocated with js_malloc; that buffer belongs to the sender's runtime and
 *     must be freed on the sender's thread, but a message can be freed on the
 *     receiver's thread, so the bytes are copied into a tjs__malloc'd buffer and
 *     the original js_free'd here. (There is no API to make JS_WriteObject2 write
 *     into a caller-provided buffer, so the copy is unavoidable.) Only the message of
 *     a structuredClone() keeps the original, because it never leaves its thread.
 *   - Deserialize with JS_ReadObject2 in the owner ctx; it only reads the buffer.
 *   - SharedArrayBuffer refcounts: JS_WriteObject2 returns a ref on each SAB, which
 *     the message takes over. Whether the message is delivered or dropped, those
 *     refs are released when it is freed; the read path takes its own dups that ride
 *     with the reconstructed buffers.
 */

#include "mem.h"
#include "private.h"
#include "tjs.h"
#include "utils.h"

#include <stdatomic.h>
#include <string.h>

typedef struct TJSPort TJSPort;
typedef struct TJSMailbox TJSMailbox;

static uv_once_t channel_once = UV_ONCE_INIT;

/* The BroadcastChannel registry: every open BroadcastChannel across all threads,
 * linked through TJSBroadcast.link and guarded by this one lock. */
static uv_mutex_t bc_lock;
typedef struct TJSBroadcast TJSBroadcast;
static struct list_head bc_list;

static void channel_global_init(void) {
    CHECK_EQ(uv_mutex_init(&bc_lock), 0);
    init_list_head(&bc_list);
}

/* What a transferred object becomes on delivery; mirrors polyfills/streams.js. */
enum {
    TRANSFER_PORT = 0,
    TRANSFER_READABLE,
    TRANSFER_WRITABLE,
    TRANSFER_TRANSFORM, /* made from the next two objects, its sides, and without a port */
};

/* A transferred object carried inside a message: the two mailbox refs that make up
 * its port (the one it receives on and the one it sends to). Reconstructed into a
 * fresh port on delivery. */
typedef struct {
    TJSMailbox *rx; /* receive side */
    TJSMailbox *tx; /* send side (the peer's receive side) */
    int32_t type;   /* TRANSFER_* */
} TJSPortRef;

typedef struct TJSChannelMsg {
    struct list_head link; /* inbox queue membership */
    void **sabs;           /* tjs__malloc'd list of SAB pointers, with a ref on each */
    int nsabs;
    TJSPortRef *ports; /* tjs__malloc'd list of transferred ports carried inline */
    int nports;
    bool is_error;    /* an error report (worker uncaught error), not a normal message */
    JSContext *local; /* the context that `data` belongs to, for a message that never leaves it */
    uint8_t *data;    /* serialized payload: js_malloc'd if `local` is set, else `payload` */
    size_t data_len;
    uint8_t payload[]; /* allocated together with the struct */
} TJSChannelMsg;

/* Delivery kind handed to the JS deliver callback (message / messageerror / error). */
enum {
    CHANNEL_DELIVER_MESSAGE = 0,
    CHANNEL_DELIVER_MESSAGE_ERROR,
    CHANNEL_DELIVER_ERROR,
};

static void port_ref_destroy(TJSPortRef *ref);
static void port_async_cb(uv_async_t *handle);

/* Release the refs on the SABs and forget them, so a subsequent free can't
 * look at the now-dangling pointers. Idempotent. */
static void channel_msg_release_sabs(TJSChannelMsg *m) {
    for (int i = 0; i < m->nsabs; i++) {
        tjs__sab_free(NULL, m->sabs[i]);
    }
    tjs__free(m->sabs);
    m->sabs = NULL;
    m->nsabs = 0;
}

/* Free a message and everything it still owns. After a successful delivery the
 * caller has already released the SABs (nsabs reset to 0) and adopted the ports
 * (nports reset to 0), so this just frees the backing memory; for a message that
 * is dropped undelivered it also releases the refs on the SABs and reclaims
 * the in-transit ports. */
static void channel_msg_free(TJSChannelMsg *m) {
    channel_msg_release_sabs(m);
    for (int i = 0; i < m->nports; i++) {
        port_ref_destroy(&m->ports[i]);
    }
    tjs__free(m->ports);
    if (m->local) {
        js_free(m->local, m->data);
    }
    tjs__free(m);
}

/* For a payload of `len` bytes, which the caller copies to `data`. */
static TJSChannelMsg *channel_msg_new(size_t len) {
    TJSChannelMsg *m = tjs__mallocz(sizeof(*m) + len);
    if (m) {
        m->data = m->payload;
        m->data_len = len;
    }
    return m;
}

/* Serialize `value` into a message (does not enqueue it, carries no ports).
 * Runs user code: getters of `value`.
 * `ports` are the objects in the transfer list that are not ArrayBuffers: `value` may
 * contain them, and the receiver must read it with as many objects in the same order.
 * If `local`, the message can only be read and freed by this context, which saves
 * copying the payload.
 * Returns NULL and sets a pending exception on failure (caller reports it). */
static TJSChannelMsg *channel_msg_build(JSContext *ctx,
                                        JSValueConst value,
                                        JSValueConst *ports,
                                        int nports,
                                        bool local) {
    size_t len;
    JSSABTab sab_tab;
    uint8_t *buf = JS_WriteObjectWithRefs(ctx, &len, value, TJS__CLONE_WRITE_FLAGS, &sab_tab, ports, nports);
    if (!buf) {
        return NULL;
    }

    TJSChannelMsg *m = channel_msg_new(local ? 0 : len);
    if (!m) {
        js_free(ctx, buf);
        tjs__sab_tab_free(ctx, &sab_tab);
        JS_ThrowOutOfMemory(ctx);
        return NULL;
    }
    if (local) {
        m->local = ctx;
        m->data = buf;
        m->data_len = len;
    } else {
        memcpy(m->data, buf, len);
        js_free(ctx, buf);
    }

    /* Copy the SAB pointer list into the (thread-shared) message, which takes over
     * the refs, so the buffers survive until it is consumed or dropped. */
    if (sab_tab.len > 0) {
        m->sabs = tjs__malloc(sizeof(void *) * sab_tab.len);
        if (!m->sabs) {
            tjs__sab_tab_free(ctx, &sab_tab);
            channel_msg_free(m);
            JS_ThrowOutOfMemory(ctx);
            return NULL;
        }
        for (int i = 0; i < sab_tab.len; i++) {
            m->sabs[i] = sab_tab.tab[i];
        }
        m->nsabs = sab_tab.len;
    }
    js_free(ctx, sab_tab.tab);

    return m;
}

/* Duplicate a built message: copy the payload and take a ref of its own on each
 * SAB. Ports are never duplicated (only one endpoint can receive a
 * transferred port), so the copy carries none. Returns NULL on OOM. */
static TJSChannelMsg *channel_msg_dup(const TJSChannelMsg *src) {
    TJSChannelMsg *m = channel_msg_new(src->data_len);
    if (!m) {
        return NULL;
    }
    memcpy(m->data, src->data, src->data_len);
    if (src->nsabs > 0) {
        m->sabs = tjs__malloc(sizeof(void *) * src->nsabs);
        if (!m->sabs) {
            tjs__free(m);
            return NULL;
        }
        for (int i = 0; i < src->nsabs; i++) {
            m->sabs[i] = src->sabs[i];
            tjs__sab_dup(NULL, src->sabs[i]);
        }
        m->nsabs = src->nsabs;
    }
    return m;
}

struct TJSMailbox {
    atomic_int refcount; /* owner port + peer port (+ in-transit); freed at 0 */
    atomic_int senders;  /* the refs that can still post here; at 0 no message can follow */
    uv_mutex_t lock;
    struct list_head messages; /* inbox (TJSChannelMsg.link) */
    TJSPort *owner;            /* the port of this inbox (NULL if in-transit or closed) */
    bool closed;
};

static TJSMailbox *mailbox_new(void) {
    TJSMailbox *mb = tjs__mallocz(sizeof(*mb));
    if (!mb) {
        return NULL;
    }
    CHECK_EQ(uv_mutex_init(&mb->lock), 0);
    atomic_init(&mb->refcount, 0);
    atomic_init(&mb->senders, 0);
    init_list_head(&mb->messages);
    return mb;
}

static void mailbox_ref(TJSMailbox *mb) {
    atomic_fetch_add(&mb->refcount, 1);
}

/* Close the mailbox and drop any buffered messages under a single lock hold, then
 * free them outside it (freeing a message may close other mailboxes). The owner
 * is a mailbox's own receiving port or NULL, never another port; clearing it
 * stops a late cross-thread post from waking a port that is going away. Once
 * `closed` is set posts are dropped, so the owner is never read again either. */
static void mailbox_close(TJSMailbox *mb) {
    struct list_head drained, *el, *el1;
    uv_mutex_lock(&mb->lock);
    mb->closed = true;
    mb->owner = NULL;
    list_splice_init(&drained, &mb->messages);
    uv_mutex_unlock(&mb->lock);
    list_for_each_safe(el, el1, &drained) {
        channel_msg_free(list_entry(el, TJSChannelMsg, link));
    }
}

/* Tear a mailbox down once its last ref is gone. At refcount 0 no other thread
 * can reference it, so drop anything still buffered without locking, then destroy
 * the lock and free it. */
static void mailbox_destroy(TJSMailbox *mb) {
    CHECK_EQ(atomic_load(&mb->refcount), 0);
    struct list_head *el, *el1;
    list_for_each_safe(el, el1, &mb->messages) {
        channel_msg_free(list_entry(el, TJSChannelMsg, link));
    }
    uv_mutex_destroy(&mb->lock);
    tjs__free(mb);
}

static void mailbox_unref(TJSMailbox *mb) {
    if (atomic_fetch_sub(&mb->refcount, 1) != 1) {
        return;
    }
    mailbox_destroy(mb);
}

/* A ref that can post. */
static void mailbox_ref_sender(TJSMailbox *mb) {
    mailbox_ref(mb);
    atomic_fetch_add(&mb->senders, 1);
}

static void mailbox_unref_sender(TJSMailbox *mb);

/* A transferred port that will never be adopted (its message was dropped or
 * failed to deserialize): close its receive side so the former peer's sends drop,
 * then release both mailbox refs the message carried. */
static void port_ref_destroy(TJSPortRef *ref) {
    if (ref->type == TRANSFER_TRANSFORM) {
        return;
    }
    mailbox_close(ref->rx);
    mailbox_unref(ref->rx);
    mailbox_unref_sender(ref->tx);
}

/* Port lifecycle. OPEN, STARTED and ENDED are the live states (can send and be
 * transferred); CLOSED and DETACHED (transferred away) are terminal. */
typedef enum {
    PORT_OPEN, /* not receiving: not start()ed yet, or stop()ped */
    PORT_STARTED,
    PORT_ENDED, /* the peer is closed and every message was delivered */
    PORT_CLOSED,
    PORT_DETACHED,
} TJSPortState;

struct TJSPort {
    JSContext *ctx;
    TJSMailbox *rx; /* I receive here (holds one ref) */
    TJSMailbox *tx; /* I send here (holds one ref) */
    uv_async_t async;
    TJSPortState state;
    bool unref;         /* started, but does not keep the loop alive by itself */
    bool listed;        /* only while channel_msg_build_transfer() looks for duplicates */
    JSValue deliver_fn; /* JS (data, ports, kind) -> dispatch */
    JSValue ended_fn;   /* JS () -> the port has ended; undefined on a worker channel */
};

/* Drop a ref that could post. The last one wakes the owner: its inbox has ended. */
static void mailbox_unref_sender(TJSMailbox *mb) {
    if (atomic_fetch_sub(&mb->senders, 1) == 1) {
        uv_mutex_lock(&mb->lock);
        if (mb->owner) {
            uv_async_send(&mb->owner->async);
        }
        uv_mutex_unlock(&mb->lock);
    }
    mailbox_unref(mb);
}

static TJSPort *tjs_port_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_PORT));
}

static bool port_is_live(const TJSPort *p) {
    return p->state == PORT_OPEN || p->state == PORT_STARTED || p->state == PORT_ENDED;
}

/* Wrap (rx, tx) as a port handle, taking a fresh ref on each mailbox. The async
 * handle is created up front (unref'd, so it doesn't keep the loop alive until
 * start()), which lets libuv's own handle state stand in for a separate "is it
 * initialized" flag. Failure can only happen before the refs are taken, so there
 * is nothing to unwind. */
static JSValue tjs_new_port(JSContext *ctx, TJSMailbox *rx, TJSMailbox *tx) {
    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_PORT));
    if (JS_IsException(obj)) {
        return obj;
    }
    TJSPort *p = tjs__mallocz(sizeof(*p));
    if (!p) {
        JS_FreeValue(ctx, obj);
        return JS_ThrowOutOfMemory(ctx);
    }
    p->ctx = ctx;
    p->rx = rx;
    p->tx = tx;
    p->state = PORT_OPEN;
    p->deliver_fn = JS_UNDEFINED;
    p->ended_fn = JS_UNDEFINED;
    mailbox_ref(rx);
    mailbox_ref_sender(tx);
    CHECK_EQ(uv_async_init(tjs_get_loop(ctx), &p->async, port_async_cb), 0);
    p->async.data = p;
    uv_unref((uv_handle_t *) &p->async);
    uv_mutex_lock(&rx->lock);
    CHECK_NULL(rx->owner);
    rx->owner = p;
    uv_mutex_unlock(&rx->lock);
    JS_SetOpaque(obj, p);
    return obj;
}

/* Reconstruct a transferred port on this thread. The message carries one ref on
 * each mailbox; the new port takes its own, so we drop the carried refs after. */
static JSValue tjs_new_port_from_ref(JSContext *ctx, TJSPortRef *ref) {
    JSValue obj = tjs_new_port(ctx, ref->rx, ref->tx);
    if (JS_IsException(obj)) {
        port_ref_destroy(ref); /* couldn't wrap it; don't leak the channel */
        return obj;
    }
    /* The peer may have closed while nobody owned the inbox. */
    if (atomic_load(&ref->rx->senders) == 0) {
        TJSPort *p = JS_GetOpaque(obj, tjs__class_id(ctx, TJS_CLASS_PORT));
        uv_async_send(&p->async);
    }
    mailbox_unref(ref->rx);
    mailbox_unref_sender(ref->tx);
    return obj;
}

/* Turn the ports carried in `m` into the objects that were transferred with them, consuming
 * them from the message. Returns NULL with an exception pending on failure. */
static JSValue *channel_msg_adopt_ports(JSContext *ctx, TJSChannelMsg *m) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    int nports = m->nports;
    JSValue *ports = js_malloc(ctx, sizeof(*ports) * nports);
    if (!ports) {
        return NULL;
    }

    /* As any callback into JS: the program can replace the parent class of MessagePort,
     * and its code runs here then. */
    qrt->callback_depth++;

    /* From the last to the first, so that m->nports always counts the ones that are
     * still to be reclaimed with the message. */
    while (m->nports > 0) {
        int i = --m->nports;
        TJSPortRef *ref = &m->ports[i];
        JSValue type = JS_NewInt32(ctx, ref->type);
        if (ref->type == TRANSFER_TRANSFORM) {
            JSValueConst args[] = { type, ports[i + 1], ports[i + 2] };
            ports[i] = JS_Call(ctx, qrt->builtins.create_transferred_func, JS_UNDEFINED, countof(args), args);
        } else {
            JSValue handle = tjs_new_port_from_ref(ctx, ref);
            JSValueConst args[] = { type, handle };
            ports[i] = JS_IsException(handle)
                           ? JS_EXCEPTION
                           : JS_Call(ctx, qrt->builtins.create_transferred_func, JS_UNDEFINED, countof(args), args);
            JS_FreeValue(ctx, handle);
        }
        if (JS_IsException(ports[i])) {
            while (++i < nports) {
                JS_FreeValue(ctx, ports[i]);
            }
            js_free(ctx, ports);
            ports = NULL;
            break;
        }
    }

    qrt->callback_depth--;

    return ports;
}

/* Read the message, with the transferred objects in the places where it refers to them. Runs
 * JS. If there are any, `*pports` becomes a js_malloc'd list of them, in the order of the
 * transfer list. */
static JSValue channel_msg_read(JSContext *ctx, TJSChannelMsg *m, JSValue **pports) {
    int nports = m->nports;
    JSValue *ports = NULL;

    *pports = NULL;
    if (nports > 0 && !(ports = channel_msg_adopt_ports(ctx, m))) {
        return JS_EXCEPTION;
    }

    JSSABTab sab_tab = { .tab = NULL, .len = 0 };
    /* JS_READ_OBJ_SAB is required to reconstruct any SharedArrayBuffers the payload
     * references: the deserializer takes its own ref on each, owned thereafter by
     * the reconstructed JS object. sab_tab is only the list of those SABs, so
     * freeing the table array releases the list, not the refs. */
    JSValue data = JS_ReadObjectWithRefs(ctx, m->data, m->data_len, TJS__CLONE_READ_FLAGS, &sab_tab, ports, nports);
    js_free(ctx, sab_tab.tab);

    if (JS_IsException(data)) {
        /* Nothing else refers to them, so this closes them. */
        for (int i = 0; i < nports; i++) {
            JS_FreeValue(ctx, ports[i]);
        }
        js_free(ctx, ports);
        return data;
    }

    *pports = ports;
    return data;
}

static void port_dispatch_one(JSContext *ctx, TJSPort *p, TJSChannelMsg *m) {
    /* Creating the transferred objects runs JS, and so does reading some objects, such as a
     * Blob. The message is dropped. */
    if (!tjs__can_run_callback(TJS_GetRuntime(ctx))) {
        return;
    }

    /* A started port always has a deliver function, and port_drain only delivers to
     * those. Hold it: the JS called below could close the port. */
    CHECK(JS_IsFunction(ctx, p->deliver_fn));
    JSValue deliver_fn = JS_DupValue(ctx, p->deliver_fn);

    int nports = m->nports;
    JSValue *port_objs;
    JSValue data = channel_msg_read(ctx, m, &port_objs);

    /* The JS side treats undefined as an empty port list, so no array is allocated in
     * the common no-transfer case. As in the HTML standard, only a MessagePort is in the
     * list, not a stream. */
    JSValue ports = JS_UNDEFINED;
    if (port_objs) {
        int n = 0;
        for (int i = 0; i < nports; i++) {
            if (m->ports[i].type == TRANSFER_PORT) {
                port_objs[n++] = port_objs[i];
            } else {
                JS_FreeValue(ctx, port_objs[i]);
            }
        }
        if (n > 0) {
            ports = JS_NewArrayFrom(ctx, n, port_objs);
            if (JS_IsException(ports)) {
                JS_FreeValue(ctx, data);
                data = JS_EXCEPTION;
                ports = JS_UNDEFINED;
            }
        }
        js_free(ctx, port_objs);
    }

    int kind = m->is_error ? CHANNEL_DELIVER_ERROR : CHANNEL_DELIVER_MESSAGE;
    if (JS_IsException(data)) {
        /* The payload can't be reconstructed: deliver a bare 'messageerror'. A
         * MessageEvent has no field for the underlying error, so it is dropped here. */
        JS_FreeValue(ctx, JS_GetException(ctx));
        data = JS_UNDEFINED;
        kind = CHANNEL_DELIVER_MESSAGE_ERROR;
    }

    JSValue args[3] = { data, ports, JS_NewInt32(ctx, kind) };
    tjs_call_handler(ctx, deliver_fn, 3, args);

    JS_FreeValue(ctx, data);
    JS_FreeValue(ctx, ports);
    JS_FreeValue(ctx, deliver_fn);
}

/* The peer is closed and nothing it sent is left. */
static void port_end(TJSPort *p) {
    p->state = PORT_ENDED;
    uv_unref((uv_handle_t *) &p->async);

    if (!JS_IsUndefined(p->ended_fn)) {
        tjs_call_handler(p->ctx, p->ended_fn, 0, NULL);
    }
}

static void port_drain(TJSPort *p) {
    JSContext *ctx = p->ctx;
    /* Only looked at while the port stays started, and so while the message is ours. */
    const struct list_head *last = NULL;
    bool last_done = false;

    /* This runs on the owner's loop thread, the only thread that mutates p->state
     * or p->rx (start/stop/close/transfer all happen here), and p holds a ref on
     * p->rx until it is closed or transferred (both owner-thread operations) — so
     * neither can change or be freed under us without a lock. Only the mailbox's
     * message list is shared across threads, and that is taken under p->rx->lock.
     *
     * A wake may arrive before the port is started, or after it was stopped, closed or
     * transferred, and a handler may do any of these. What is left then stays in the
     * mailbox. */
    while (p->state == PORT_OPEN || p->state == PORT_STARTED) {
        TJSChannelMsg *m = NULL;
        bool ended = false;

        uv_mutex_lock(&p->rx->lock);
        if (list_empty(&p->rx->messages)) {
            ended = atomic_load(&p->rx->senders) == 0;
        } else if (p->state == PORT_STARTED && !last_done) {
            if (!last) {
                last = p->rx->messages.prev;
            }
            m = list_entry(p->rx->messages.next, TJSChannelMsg, link);
            list_del(&m->link);
        }
        uv_mutex_unlock(&p->rx->lock);

        if (ended) {
            port_end(p);
        }
        if (!m) {
            break;
        }

        /* Later messages come with a wake of their own, so a busy sender can't keep
         * the loop from doing anything else. The end does not: the wake of the last
         * message may be the only one. */
        last_done = &m->link == last;
        port_dispatch_one(ctx, p, m);
        channel_msg_free(m);
    }
}

static void port_async_cb(uv_async_t *handle) {
    TJSPort *p = handle->data;
    CHECK_NOT_NULL(p);
    port_drain(p);
    if (p->unref) {
        /* tjs__channel_ref_pending() */
        uv_unref((uv_handle_t *) &p->async);
    }
}

static void port_ref_pending_cb(uv_handle_t *handle, void *arg) {
    if (handle->type != UV_ASYNC || ((uv_async_t *) handle)->async_cb != port_async_cb) {
        return;
    }
    TJSPort *p = handle->data;
    if (p->state != PORT_STARTED || !p->unref) {
        return;
    }
    uv_mutex_lock(&p->rx->lock);
    bool pending = !list_empty(&p->rx->messages);
    uv_mutex_unlock(&p->rx->lock);
    if (pending) {
        uv_ref(handle);
        uv_async_send(&p->async);
        *(bool *) arg = true;
    }
}

/* A port that does not keep the loop alive must still get what was sent to it. Called when
 * nothing else keeps the loop alive; returns whether it has to go on. */
bool tjs__channel_ref_pending(uv_loop_t *loop) {
    bool pending = false;
    uv_walk(loop, port_ref_pending_cb, &pending);
    return pending;
}

static void port_async_close_cb(uv_handle_t *handle) {
    TJSPort *p = handle->data;
    CHECK_NOT_NULL(p);
    tjs__free(p);
}

/* Detach from both mailboxes: close the receive side (so the peer's future posts
 * drop) and release both refs. Safe to call once. */
static void port_release_mailboxes(TJSPort *p) {
    if (p->rx) {
        mailbox_close(p->rx);
        mailbox_unref(p->rx);
        p->rx = NULL;
    }
    if (p->tx) {
        mailbox_unref_sender(p->tx);
        p->tx = NULL;
    }
}

/* close(): detach from the channel and stop keeping the loop alive. The struct
 * and its async handle are reclaimed by the finalizer (the JS wrapper still holds
 * this handle), so nothing is freed here. */
static void port_do_close(TJSPort *p) {
    if (!port_is_live(p)) {
        return;
    }
    p->state = PORT_CLOSED;
    port_release_mailboxes(p);
    uv_unref((uv_handle_t *) &p->async);
}

/* Transfer the port out: unbind from its receive side, move both mailbox refs
 * into `out`, and detach the handle. The (now useless) async handle and the
 * struct are reclaimed by the finalizer. */
static void port_do_transfer(TJSPort *p, TJSPortRef *out) {
    uv_mutex_lock(&p->rx->lock);
    /* Clear the owner so the peer's sends won't wake a detached port. */
    CHECK(p->rx->owner == p);
    p->rx->owner = NULL;
    uv_mutex_unlock(&p->rx->lock);

    /* Stop the old owner's async from keeping this loop alive. */
    uv_unref((uv_handle_t *) &p->async);

    out->rx = p->rx;
    out->tx = p->tx;
    p->rx = NULL;
    p->tx = NULL;
    p->state = PORT_DETACHED;
}

static void tjs_port_finalizer(JSRuntime *rt, JSValue val) {
    TJSPort *p = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_PORT));
    if (!p) {
        return;
    }

    JS_FreeValueRT(rt, p->deliver_fn);
    p->deliver_fn = JS_UNDEFINED;
    JS_FreeValueRT(rt, p->ended_fn);
    p->ended_fn = JS_UNDEFINED;

    port_do_close(p);

    /* The async is always created in the constructor, so it must always be
     * closed; the struct is freed in its close callback. */
    uv_close((uv_handle_t *) &p->async, port_async_close_cb);
}

static void tjs_port_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSPort *p = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_PORT));
    if (p) {
        JS_MarkValue(rt, p->deliver_fn, mark_func);
        JS_MarkValue(rt, p->ended_fn, mark_func);
    }
}

static JSClassDef tjs_port_class = {
    "MessagePortHandle",
    .finalizer = tjs_port_finalizer,
    .gc_mark = tjs_port_mark,
};

/* Post a built message to `mb`, the peer's inbox, and wake its owner. If the peer is
 * closed the message is dropped (freed) here. A message for a peer that is not
 * started, or that is in transit and so has no owner, stays buffered: start()'s
 * initial wake flushes it. */
static void port_post(TJSMailbox *mb, TJSChannelMsg *m) {
    /* Guard against a self-referential enqueue: if the message transfers a port
     * whose receive mailbox is the destination itself (the sender shipped its own
     * entangled partner), the message would land in a mailbox it holds a ref to.
     * That mailbox has no owner left — the partner that would drain it is inside
     * this very message — so the message is undeliverable and would leak. Drop it;
     * this matches a browser discarding a message posted to a disentangled port. */
    for (int i = 0; i < m->nports; i++) {
        if (m->ports[i].rx == mb) {
            channel_msg_free(m);
            return;
        }
    }

    uv_mutex_lock(&mb->lock);
    if (mb->closed) {
        uv_mutex_unlock(&mb->lock);
        channel_msg_free(m);
        return;
    }
    list_add_tail(&m->link, &mb->messages);
    if (mb->owner) {
        uv_async_send(&mb->owner->async);
    }
    uv_mutex_unlock(&mb->lock);
}

static bool transfer_type_is(JSValueConst type, int32_t expected) {
    return JS_VALUE_GET_TAG(type) == JS_TAG_INT && JS_VALUE_GET_INT(type) == expected;
}

/* The JS that makes the lists uses functions that the program can replace, such as push(), and
 * reading a message relies on the types. */
static bool transfer_type_is_valid(JSValueConst *types, int64_t i, int64_t n) {
    if (transfer_type_is(types[i], TRANSFER_TRANSFORM)) {
        return n - i > 2 && transfer_type_is(types[i + 1], TRANSFER_READABLE) &&
               transfer_type_is(types[i + 2], TRANSFER_WRITABLE);
    }
    return transfer_type_is(types[i], TRANSFER_PORT) || transfer_type_is(types[i], TRANSFER_READABLE) ||
           transfer_type_is(types[i], TRANSFER_WRITABLE);
}

/* Serialize a value and move its transfer list into the message. Either all of the list
 * is transferred or, if this returns NULL with an exception pending, nothing.
 * argv: value, objects, types, handles, buffers, check
 * objects: array of the objects to transfer that are not ArrayBuffers.
 * types: array of what they become, TRANSFER_*.
 * handles: array of their native MessagePortHandle objects, null for a TRANSFER_TRANSFORM.
 * buffers: array of ArrayBuffers to detach (content already cloned).
 * check: undefined, or a function that throws if one of the objects can't be transferred any more.
 * local: see channel_msg_build(). */
static TJSChannelMsg *channel_msg_build_transfer(JSContext *ctx, JSValue *argv, bool local) {
    int64_t nports = 0, nbufs = 0;
    if (JS_GetLength(ctx, argv[1], &nports) || JS_GetLength(ctx, argv[4], &nbufs)) {
        return NULL;
    }

    /* Snapshot the lists up front: reading an array element can run JS (an
     * accessor), and between the checks below and the transfer no JS may run, or
     * it could pin a buffer we are about to free. */
    int64_t nvals = 3 * nports + nbufs;
    JSValue *vals = tjs__malloc(sizeof(JSValue) * (nvals + 1));
    if (!vals) {
        JS_ThrowOutOfMemory(ctx);
        return NULL;
    }
    JSValue *ports = vals, *types = ports + nports, *handles = types + nports, *bufs = handles + nports;
    for (int64_t i = 0; i < nports; i++) {
        ports[i] = JS_GetPropertyUint32(ctx, argv[1], (uint32_t) i);
        types[i] = JS_GetPropertyUint32(ctx, argv[2], (uint32_t) i);
        handles[i] = JS_GetPropertyUint32(ctx, argv[3], (uint32_t) i);
    }
    for (int64_t i = 0; i < nbufs; i++) {
        bufs[i] = JS_GetPropertyUint32(ctx, argv[4], (uint32_t) i);
    }

    bool moved = false;
    TJSChannelMsg *m = channel_msg_build(ctx, argv[0], ports, nports, local);
    if (!m) {
        goto done;
    }

    if (nports > 0) {
        m->ports = tjs__malloc(sizeof(TJSPortRef) * nports);
        if (!m->ports) {
            JS_ThrowOutOfMemory(ctx);
            goto done;
        }
    }

    if (!JS_IsUndefined(argv[5])) {
        JSValue ret = JS_Call(ctx, argv[5], JS_UNDEFINED, 0, NULL);
        if (JS_IsException(ret)) {
            goto done;
        }
        JS_FreeValue(ctx, ret);
    }

    /* Serialization can run user code (getters), so check everything again before
     * anything moves: either the whole list is transferred or nothing.
     *
     * A port may have been closed or transferred. The message refers to the ports by
     * their position, so none can be left out. */
    int64_t nlisted = 0;
    for (; nlisted < nports; nlisted++) {
        if (!transfer_type_is_valid(types, nlisted, nports)) {
            JS_ThrowDOMException(ctx, "DataCloneError", "The transfer list is invalid");
            break;
        }
        if (JS_VALUE_GET_INT(types[nlisted]) == TRANSFER_TRANSFORM) {
            continue;
        }
        TJSPort *tp = tjs_port_get(ctx, handles[nlisted]);
        if (!tp) {
            break;
        }
        if (tp->listed) {
            JS_ThrowDOMException(ctx, "DataCloneError", "A transferable was listed more than once");
            break;
        }
        if (!port_is_live(tp)) {
            JS_ThrowDOMException(ctx, "DataCloneError", "A transferred port is detached");
            break;
        }
        tp->listed = true;
    }
    for (int64_t i = 0; i < nlisted; i++) {
        if (JS_VALUE_GET_INT(types[i]) != TRANSFER_TRANSFORM) {
            tjs_port_get(ctx, handles[i])->listed = false;
        }
    }
    if (nlisted < nports) {
        goto done;
    }

    /* A native write may have started, which pins its buffer. */
    for (int64_t i = 0; i < nbufs; i++) {
        if (!tjs__check_buf_transfer(ctx, bufs[i])) {
            goto done;
        }
    }

    for (int64_t i = 0; i < nports; i++) {
        TJSPortRef *ref = &m->ports[m->nports++];
        *ref = (TJSPortRef){ .type = JS_VALUE_GET_INT(types[i]) };
        if (ref->type != TRANSFER_TRANSFORM) {
            port_do_transfer(tjs_port_get(ctx, handles[i]), ref);
        }
    }
    for (int64_t i = 0; i < nbufs; i++) {
        JS_DetachArrayBuffer(ctx, bufs[i]);
    }
    moved = true;

done:
    for (int64_t i = 0; i < nvals; i++) {
        JS_FreeValue(ctx, vals[i]);
    }
    tjs__free(vals);
    if (m && !moved) {
        channel_msg_free(m);
        m = NULL;
    }
    return m;
}

/* port.postMessage(value, objects, types, handles, buffers, check): see channel_msg_build_transfer(). */
static JSValue tjs_port_postmessage(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSPort *p = tjs_port_get(ctx, this_val);
    if (!p) {
        return JS_EXCEPTION;
    }
    if (!port_is_live(p)) {
        return JS_ThrowTypeError(ctx, "port is detached");
    }

    /* A getter can close or transfer this port. As in the HTML standard, the message
     * goes to the peer it had when postMessage() was called. */
    TJSMailbox *tx = p->tx;
    mailbox_ref_sender(tx);

    JSValue ret = JS_EXCEPTION;
    TJSChannelMsg *m = channel_msg_build_transfer(ctx, argv, false);
    if (m) {
        port_post(tx, m);
        ret = JS_UNDEFINED;
    }
    mailbox_unref_sender(tx);

    return ret;
}

/* core.structuredCloneWithTransfer(value, objects, types, handles, buffers, check): see
 * channel_msg_build_transfer(). If only reading the copy fails, the list was transferred. */
static JSValue tjs_structured_clone_with_transfer(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSChannelMsg *m = channel_msg_build_transfer(ctx, argv, true);
    if (!m) {
        return JS_EXCEPTION;
    }

    int nports = m->nports;
    JSValue *ports;
    JSValue ret = channel_msg_read(ctx, m, &ports);
    channel_msg_free(m);

    /* The copy refers to those that it contains. The other ones close here. */
    if (ports) {
        for (int i = 0; i < nports; i++) {
            JS_FreeValue(ctx, ports[i]);
        }
        js_free(ctx, ports);
    }

    return ret;
}

/* port.start(deliverFn) */
static JSValue tjs_port_start(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSPort *p = tjs_port_get(ctx, this_val);
    if (!p) {
        return JS_EXCEPTION;
    }
    /* Idempotent, and a no-op on an ended, closed or transferred port. */
    if (p->state != PORT_OPEN) {
        return JS_UNDEFINED;
    }

    JS_FreeValue(ctx, p->deliver_fn);
    p->deliver_fn = JS_DupValue(ctx, argv[0]);

    /* Keep the loop alive now that we are receiving (the async is created,
     * unref'd, in the constructor). */
    uv_ref((uv_handle_t *) &p->async);

    p->state = PORT_STARTED;

    /* Wake once to flush anything buffered before start(); a spurious wake with
     * an empty inbox is harmless. */
    uv_async_send(&p->async);

    return JS_UNDEFINED;
}

/* port.stop(): messages wait in the mailbox again, until the next start(). */
static JSValue tjs_port_stop(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSPort *p = tjs_port_get(ctx, this_val);
    if (!p) {
        return JS_EXCEPTION;
    }
    if (p->state != PORT_STARTED) {
        return JS_UNDEFINED;
    }

    uv_unref((uv_handle_t *) &p->async);
    p->state = PORT_OPEN;

    /* That of a MessagePort refers to it. Without the cycle, a port that nobody listens on
     * any more is closed as soon as its last reference is gone, not by some later GC. */
    JS_FreeValue(ctx, p->deliver_fn);
    p->deliver_fn = JS_UNDEFINED;

    return JS_UNDEFINED;
}

/* port.ref() and port.unref(): whether a started port keeps the loop alive. */
static JSValue tjs_port_ref(JSContext *ctx, JSValue this_val, int argc, JSValue *argv, int magic) {
    TJSPort *p = tjs_port_get(ctx, this_val);
    if (!p) {
        return JS_EXCEPTION;
    }
    if (p->state == PORT_STARTED) {
        p->unref = !magic;
        if (magic) {
            uv_ref((uv_handle_t *) &p->async);
        } else {
            uv_unref((uv_handle_t *) &p->async);
        }
    }
    return JS_UNDEFINED;
}

/* port.onEnded(fn): called once, when the peer is closed and nothing it sent is left. */
static JSValue tjs_port_on_ended(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSPort *p = tjs_port_get(ctx, this_val);
    if (!p) {
        return JS_EXCEPTION;
    }
    JS_FreeValue(ctx, p->ended_fn);
    p->ended_fn = JS_DupValue(ctx, argv[0]);
    return JS_UNDEFINED;
}

/* port.isTransferred() */
static JSValue tjs_port_is_transferred(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSPort *p = tjs_port_get(ctx, this_val);
    if (!p) {
        return JS_EXCEPTION;
    }
    return JS_NewBool(ctx, p->state == PORT_DETACHED);
}

/* port.close() */
static JSValue tjs_port_close(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSPort *p = tjs_port_get(ctx, this_val);
    if (!p) {
        return JS_EXCEPTION;
    }
    port_do_close(p);
    return JS_UNDEFINED;
}

static const JSCFunctionListEntry tjs_port_proto_funcs[] = {
    TJS_CFUNC_DEF("postMessage", 6, tjs_port_postmessage),
    JS_CFUNC_MAGIC_DEF("ref", 0, tjs_port_ref, 1),
    JS_CFUNC_MAGIC_DEF("unref", 0, tjs_port_ref, 0),
    TJS_CFUNC_DEF("start", 1, tjs_port_start),
    TJS_CFUNC_DEF("stop", 0, tjs_port_stop),
    TJS_CFUNC_DEF("onEnded", 1, tjs_port_on_ended),
    TJS_CFUNC_DEF("isTransferred", 0, tjs_port_is_transferred),
    TJS_CFUNC_DEF("close", 0, tjs_port_close),
};

/* core.channelNew() -> [handleA, handleB] */
static JSValue tjs_channel_new(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSMailbox *m0 = mailbox_new();
    TJSMailbox *m1 = mailbox_new();
    if (!m0 || !m1) {
        if (m0) {
            mailbox_destroy(m0);
        }
        if (m1) {
            mailbox_destroy(m1);
        }
        /* mailbox_new() is a bare allocator that sets no JS exception, so throw
         * one here rather than returning JS_EXCEPTION with nothing pending. */
        return JS_ThrowOutOfMemory(ctx);
    }

    JSValue a = tjs_new_port(ctx, m0, m1); /* port A: receives on m0, sends to m1 */
    if (JS_IsException(a)) {
        mailbox_destroy(m0);
        mailbox_destroy(m1);
        return a;
    }

    JSValue b = tjs_new_port(ctx, m1, m0); /* port B: receives on m1, sends to m0 */
    if (JS_IsException(b)) {
        JS_FreeValue(ctx, a); /* finalizer drops A's refs on m0/m1 */
        return b;
    }

    JSValue arr = JS_NewArray(ctx);
    JS_SetPropertyUint32(ctx, arr, 0, a);
    JS_SetPropertyUint32(ctx, arr, 1, b);
    return arr;
}

/* The parent↔worker channel is an ordinary MessageChannel whose two sides are
 * owned by different threads' loops. The parent creates both mailboxes (holding a
 * reserved ref on each), wraps side 0 on its loop, hands the two mailboxes to the
 * worker thread which wraps side 1 on its own loop, then drops both reserved refs.
 * The mailboxes live on through the ports' own refs; if a side fails to wrap,
 * dropping its reserved ref frees that mailbox. */

bool tjs__channel_mailbox_pair(TJSMailbox **a, TJSMailbox **b) {
    TJSMailbox *m0 = mailbox_new();
    TJSMailbox *m1 = mailbox_new();
    if (!m0 || !m1) {
        if (m0) {
            mailbox_destroy(m0);
        }
        if (m1) {
            mailbox_destroy(m1);
        }
        return false;
    }
    mailbox_ref(m0); /* reserved refs, held by the caller until both ports exist */
    mailbox_ref(m1);
    *a = m0;
    *b = m1;
    return true;
}

JSValue tjs__channel_port_new(JSContext *ctx, TJSMailbox *rx, TJSMailbox *tx) {
    return tjs_new_port(ctx, rx, tx);
}

void tjs__channel_mailbox_unref(TJSMailbox *mb) {
    mailbox_unref(mb);
}

/* Disentangle a worker-channel port and let its loop exit (used on terminate).
 * The handle stays valid; the finalizer reclaims it. */
void tjs__channel_port_close(JSRuntime *rt, JSValue port_handle) {
    TJSPort *p = JS_GetOpaque(port_handle, tjs__class_id_rt(rt, TJS_CLASS_PORT));
    if (p) {
        port_do_close(p);
    }
}

/* Deliver everything already in a started worker-channel port's inbox now,
 * without waiting for its async wake. No-op unless the port is started. */
void tjs__channel_port_flush(JSRuntime *rt, JSValue port_handle) {
    TJSPort *p = JS_GetOpaque(port_handle, tjs__class_id_rt(rt, TJS_CLASS_PORT));
    if (p && p->state == PORT_STARTED) {
        port_drain(p);
    }
}

/* Stop a worker-channel port from keeping its loop alive, leaving it live: later
 * posts to the (closed) peer are dropped rather than throwing. */
void tjs__channel_port_unref(JSRuntime *rt, JSValue port_handle) {
    TJSPort *p = JS_GetOpaque(port_handle, tjs__class_id_rt(rt, TJS_CLASS_PORT));
    if (p) {
        uv_unref((uv_handle_t *) &p->async);
    }
}

/* Report an error (a worker's uncaught exception) to the peer of `port_handle`.
 * `error_obj` is a structured-clonable {message, name, stack, cause}. Best-effort: a
 * failure here must never mask the original error, so it only returns false. */
bool tjs__channel_port_post_error(JSContext *ctx, JSValue port_handle, JSValueConst error_obj) {
    TJSPort *p = JS_GetOpaque(port_handle, tjs__class_id(ctx, TJS_CLASS_PORT));
    if (!p || !port_is_live(p)) {
        return false;
    }
    TJSChannelMsg *m = channel_msg_build(ctx, error_obj, NULL, 0, false);
    if (!m) {
        JS_FreeValue(ctx, JS_GetException(ctx));
        return false;
    }
    m->is_error = true;
    port_post(p->tx, m);
    return true;
}

struct TJSBroadcast {
    JSContext *ctx;
    uv_async_t async;
    bool closed;
    JSValue deliver_fn;
    uv_mutex_t inbox_lock;     /* guards `messages` (posted from other threads) */
    struct list_head messages; /* inbox (TJSChannelMsg.link) */
    struct list_head link;     /* bc_list membership; guarded by bc_lock */
    char name[];
};

static TJSBroadcast *tjs_broadcast_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_BROADCAST));
}

static void broadcast_dispatch_one(JSContext *ctx, TJSBroadcast *bc, TJSChannelMsg *m) {
    /* Reading runs JS for some objects, such as a Blob. The message is dropped. */
    if (!tjs__can_run_callback(TJS_GetRuntime(ctx))) {
        return;
    }

    JSSABTab sab_tab = { .tab = NULL, .len = 0 };
    /* JS_READ_OBJ_SAB reconstructs any SharedArrayBuffers the payload references,
     * with the deserializer taking a ref owned by each reconstructed JS object;
     * sab_tab is only their list, so freeing the table array does not touch them. */
    JSValue data = JS_ReadObject2(ctx, m->data, m->data_len, TJS__CLONE_READ_FLAGS, &sab_tab);
    js_free(ctx, sab_tab.tab);
    bool deser_failed = JS_IsException(data);
    if (deser_failed) {
        JS_FreeValue(ctx, JS_GetException(ctx));
        data = JS_UNDEFINED;
    }

    CHECK(JS_IsFunction(ctx, bc->deliver_fn));
    JSValue args[2] = { data, JS_NewBool(ctx, deser_failed) };
    tjs_call_handler(ctx, bc->deliver_fn, 2, args);

    JS_FreeValue(ctx, data);
}

static void broadcast_async_cb(uv_async_t *handle) {
    TJSBroadcast *bc = handle->data;
    CHECK_NOT_NULL(bc);

    struct list_head inbox, *el, *el1;
    uv_mutex_lock(&bc->inbox_lock);
    list_splice_init(&inbox, &bc->messages);
    uv_mutex_unlock(&bc->inbox_lock);

    list_for_each_safe(el, el1, &inbox) {
        TJSChannelMsg *m = list_entry(el, TJSChannelMsg, link);
        if (bc->closed) {
            channel_msg_free(m);
            continue;
        }
        broadcast_dispatch_one(bc->ctx, bc, m);
        channel_msg_free(m);
    }
}

static void broadcast_async_close_cb(uv_handle_t *handle) {
    TJSBroadcast *bc = handle->data;
    CHECK_NOT_NULL(bc);
    uv_mutex_destroy(&bc->inbox_lock);
    tjs__free(bc);
}

/* Remove from the registry (must not hold bc_lock) and drop buffered messages. */
static void broadcast_do_close(TJSBroadcast *bc) {
    if (bc->closed) {
        return;
    }
    bc->closed = true;
    uv_unref((uv_handle_t *) &bc->async);

    uv_mutex_lock(&bc_lock);
    list_del(&bc->link);
    uv_mutex_unlock(&bc_lock);

    struct list_head inbox, *el, *el1;
    uv_mutex_lock(&bc->inbox_lock);
    list_splice_init(&inbox, &bc->messages);
    uv_mutex_unlock(&bc->inbox_lock);
    list_for_each_safe(el, el1, &inbox) {
        channel_msg_free(list_entry(el, TJSChannelMsg, link));
    }
}

static void tjs_broadcast_finalizer(JSRuntime *rt, JSValue val) {
    TJSBroadcast *bc = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_BROADCAST));
    if (!bc) {
        return;
    }
    JS_FreeValueRT(rt, bc->deliver_fn);
    bc->deliver_fn = JS_UNDEFINED;
    broadcast_do_close(bc);
    /* The async is always created in the constructor (before the handle is handed
     * to JS), so it must always be closed. broadcast_async_close_cb frees the
     * struct and can run after the runtime is torn down, so bc is allocated and
     * freed with the raw global allocator (tjs__malloc/tjs__free), never js_malloc. */
    uv_close((uv_handle_t *) &bc->async, broadcast_async_close_cb);
}

static void tjs_broadcast_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSBroadcast *bc = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_BROADCAST));
    if (bc) {
        JS_MarkValue(rt, bc->deliver_fn, mark_func);
    }
}

static JSClassDef tjs_broadcast_class = {
    "BroadcastChannelHandle",
    .finalizer = tjs_broadcast_finalizer,
    .gc_mark = tjs_broadcast_mark,
};

/* core.broadcastNew(name, deliverFn) -> handle */
static JSValue tjs_broadcast_new(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    uv_once(&channel_once, channel_global_init);

    const char *name = JS_ToCString(ctx, argv[0]);
    if (!name) {
        return JS_EXCEPTION;
    }

    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_BROADCAST));
    if (JS_IsException(obj)) {
        JS_FreeCString(ctx, name);
        return obj;
    }

    size_t namelen = strlen(name);
    TJSBroadcast *bc = tjs__mallocz(sizeof(*bc) + namelen + 1);
    if (!bc) {
        JS_FreeCString(ctx, name);
        JS_FreeValue(ctx, obj);
        return JS_ThrowOutOfMemory(ctx);
    }
    bc->ctx = ctx;
    memcpy(bc->name, name, namelen + 1);
    JS_FreeCString(ctx, name);
    bc->deliver_fn = JS_DupValue(ctx, argv[1]);
    init_list_head(&bc->messages);

    CHECK_EQ(uv_mutex_init(&bc->inbox_lock), 0);

    CHECK_EQ(uv_async_init(tjs_get_loop(ctx), &bc->async, broadcast_async_cb), 0);
    bc->async.data = bc;
    /* An open BroadcastChannel must not, on its own, keep the main program running: one
     * that never calls close() must still be able to exit. Buffered messages are still
     * delivered while the loop is running for other reasons.
     *
     * It does keep a worker running, as in Node.js, because a worker may be there only
     * for what arrives on it. */
    if (!TJS_GetRuntime(ctx)->is_worker) {
        uv_unref((uv_handle_t *) &bc->async);
    }

    uv_mutex_lock(&bc_lock);
    list_add(&bc->link, &bc_list);
    uv_mutex_unlock(&bc_lock);

    JS_SetOpaque(obj, bc);
    return obj;
}

/* handle.postMessage(value) */
static JSValue tjs_broadcast_postmessage(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSBroadcast *sender = tjs_broadcast_get(ctx, this_val);
    if (!sender) {
        return JS_EXCEPTION;
    }
    if (sender->closed) {
        return JS_ThrowTypeError(ctx, "BroadcastChannel is closed");
    }

    /* Serialize once; deliver an independent copy to every other subscriber. */
    TJSChannelMsg *src_msg = channel_msg_build(ctx, argv[0], NULL, 0, false);
    if (!src_msg) {
        return JS_EXCEPTION;
    }

    uv_mutex_lock(&bc_lock);
    struct list_head *el;
    list_for_each(el, &bc_list) {
        TJSBroadcast *bc = list_entry(el, TJSBroadcast, link);
        if (bc == sender || bc->closed || strcmp(bc->name, sender->name) != 0) {
            continue;
        }

        /* An independent copy per target; skip a target we can't allocate for
         * rather than deliver a message whose SAB refs lack a matching dup. */
        TJSChannelMsg *m = channel_msg_dup(src_msg);
        if (!m) {
            continue;
        }

        uv_mutex_lock(&bc->inbox_lock);
        list_add_tail(&m->link, &bc->messages);
        uv_mutex_unlock(&bc->inbox_lock);

        uv_async_send(&bc->async);
    }
    uv_mutex_unlock(&bc_lock);

    /* The source message was never enqueued anywhere; free it, with its refs on
     * the SABs. */
    channel_msg_free(src_msg);

    return JS_UNDEFINED;
}

/* handle.close() */
static JSValue tjs_broadcast_close(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSBroadcast *bc = tjs_broadcast_get(ctx, this_val);
    if (!bc) {
        return JS_EXCEPTION;
    }
    broadcast_do_close(bc);
    return JS_UNDEFINED;
}

static const JSCFunctionListEntry tjs_broadcast_proto_funcs[] = {
    TJS_CFUNC_DEF("postMessage", 1, tjs_broadcast_postmessage),
    TJS_CFUNC_DEF("close", 0, tjs_broadcast_close),
};

/* core.setCreateTransferred(createTransferred): how to make what was transferred.
 * createTransferred(type, handle) wraps a native port handle in the object that `type` stands
 * for, createTransferred(TRANSFER_TRANSFORM, readable, writable) takes the two sides. */
static JSValue tjs_channel_set_create_transferred(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    JS_FreeValue(ctx, qrt->builtins.create_transferred_func);
    qrt->builtins.create_transferred_func = JS_DupValue(ctx, argv[0]);
    return JS_UNDEFINED;
}

void tjs__mod_channel_init(JSContext *ctx, JSValue ns) {
    JSValue proto;

    /* MessagePort handle class */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_PORT, &tjs_port_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_port_proto_funcs, countof(tjs_port_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_PORT), proto);

    /* BroadcastChannel handle class */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_BROADCAST, &tjs_broadcast_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_broadcast_proto_funcs, countof(tjs_broadcast_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_BROADCAST), proto);

    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "channelNew",
                              JS_NewCFunction(ctx, tjs_channel_new, "channelNew", 0),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "setCreateTransferred",
                              JS_NewCFunction(ctx, tjs_channel_set_create_transferred, "setCreateTransferred", 1),
                              JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(
        ctx,
        ns,
        "structuredCloneWithTransfer",
        JS_NewCFunction(ctx, tjs_structured_clone_with_transfer, "structuredCloneWithTransfer", 6),
        JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx,
                              ns,
                              "broadcastNew",
                              JS_NewCFunction(ctx, tjs_broadcast_new, "broadcastNew", 2),
                              JS_PROP_C_W_E);
}
