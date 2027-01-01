/*
 * txiki.js
 *
 * Copyright (c) 2026-present Saúl Ibarra Corretgé <s@saghul.net>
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

#include "hash.h"
#include "list.h"
#include "private.h"
#include "utils.h"
#include "ws-utils.h"

#include <string.h>

#define TJS_HTTP_PROTOCOL_NAME "tjs-http"
#ifndef MIN
#define MIN(a, b) ((a) < (b) ? (a) : (b))
#endif
/* Max payload handed to a single lws_write(). Over HTTP/2 a response body
 * must be written in chunks the connection can flush per writable callback
 * (matches H2SET_MAX_FRAME_SIZE / pt_serv_buf_size); handing lws one giant
 * buffer with LWS_WRITE_HTTP_FINAL truncates h2 bodies larger than this. */
#define TJS_HTTP_WRITE_CHUNK_SIZE 16384

/*
 * A piece of a response: its head, a chunk of a streaming body, or all of a
 * buffered one.
 */
typedef struct {
    struct list_head link;
    uint8_t *data; /* includes LWS_PRE padding before actual data */
    size_t len;    /* length of actual data (not including LWS_PRE) */
    size_t sent;   /* bytes of this chunk already written (for h2 chunking) */
    bool is_head;
    bool is_final;
} TJSHttpPendingWrite;

/* Wire protocol a request arrived over. HTTP/2 and HTTP/3 are both multiplexed
 * (a request is a stream of its connection, and takes the mux response write
 * path); HTTP/3 is additionally distinguished by arriving on the QUIC vhost. */
typedef enum {
    TJS_HTTP_1_0,
    TJS_HTTP_1_1,
    TJS_HTTP_2,
    TJS_HTTP_3,
} TJSHttpVersion;

static const char *tjs_http_version_name(TJSHttpVersion v) {
    switch (v) {
        case TJS_HTTP_3:
            return "3";
        case TJS_HTTP_2:
            return "2";
        case TJS_HTTP_1_0:
            return "1.0";
        default:
            return "1.1";
    }
}

/* How long an HTTP/1.x client has to send the headers of a request, and all of
 * it: Node's headersTimeout and requestTimeout. Over HTTP/2 and HTTP/3 a request
 * may take as long as it likes, as with Node's http2. */
#define TJS_HTTP_HEADERS_TIMEOUT_SECS 60
#define TJS_HTTP_REQUEST_TIMEOUT_SECS 300

/*
 * Per-request state, managed by us (not by lws per_session_data_size).
 */
typedef struct TJSHttpRequest {
    UT_hash_handle hh;
    struct lws *wsi;
    uint64_t id;

    /* Request data accumulated during callbacks. */
    JSValue headers_arr; /* flat JS array: [name, value, name, value, ...] */
    JSValue method;      /* JS string */
    JSValue url;         /* JS string: path and query, as the client sent them */
    TBuf body_buf;
    char remote_addr[64];
    TJSHttpVersion http_version; /* wire protocol the request arrived over */
    bool body_complete;
    bool dispatched;       /* JS handler has been invoked for this request */
    bool request_received; /* tjs_http_request_received() has run for this request */
    bool chunked;          /* body is streamed to JS: it came without a Content-Length */
    bool can_upgrade;      /* it may become a WebSocket: we are in LWS_CALLBACK_HTTP_CONFIRM_UPGRADE */
    bool upgraded;         /* the handler took it for a WebSocket */

    /* Response state. */
    bool h10_keep_alive; /* an HTTP/1.0 client asked to keep the connection */
    bool close_after;    /* the handler wants the HTTP/1.x connection closed after the response */
    bool written;        /* all of the response is out, or waits in lws's own buffer */
    bool responded;      /* the head of the response is queued, or out */
    bool ended;          /* and so is the end of its body */
    bool client_ended;   /* the client ended its side: only what is queued still goes out */
    bool failed;         /* tjs_http_response_failed() has run for this request */
    bool streaming;
    bool chunked_response; /* streaming response framed with Transfer-Encoding: chunked */
    struct list_head pending_writes;
} TJSHttpRequest;

/* Once either side closes, a client that takes nothing for this long is cut off: one
 * that stopped reading could keep the connection forever. */
#define TJS_WS_CLOSE_STALL_SECS 15

/* Once the server was closed, a client has this long for all of it: the messages it still gets and the closing
 * handshake. */
#define TJS_WS_SERVER_CLOSE_SECS 5

/*
 * Per-WS-connection state (allocated when server.upgrade() is called).
 */
typedef struct TJSWsConnection {
    JSContext *ctx;
    JSValue this_val; /* prevent GC (the JS ws object) */
    JSValue data;     /* ws.data (user-provided per-connection state) */
    struct lws *wsi;
    UT_hash_handle hh; /* in TJSHttpServer websockets, keyed by wsi */
    bool established;  /* the handshake is done */
    TBuf recv_buf;
    bool recv_is_binary;
    struct list_head pending_writes;
    TJSWsClose closing;
    char remote_addr[64];
    /* Custom response headers for the 101 upgrade (parallel arrays, consumed in ADD_HEADERS). */
    JSValue header_names;
    JSValue header_values;
} TJSWsConnection;

enum { WS_EVENT_OPEN = 0, WS_EVENT_MESSAGE, WS_EVENT_CLOSE, WS_EVENT_ERROR, WS_EVENT_MAX };

/*
 * Per-server state.
 */
typedef struct {
    /* Self-pin keeping the JS wrapper (and thus this struct, which is the user
     * pointer of the vhost) alive while lws still owns a vhost.
     * Registered with the runtime, so teardown releases it even when lws never
     * reports the vhost gone — see the PROTOCOL_DESTROY handler. */
    TJSHandlePin pin;
    JSContext *ctx;
    JSValue callback;                   /* JS onrequest handler */
    JSValue body_chunk_callback;        /* JS onBodyChunk handler for streaming bodies */
    JSValue close_callback;             /* JS onClose, invoked when lws fires PROTOCOL_DESTROY */
    JSValue request_close_callback;     /* JS onRequestClose: an unfinished request's connection closed */
    JSValue ws_callbacks[WS_EVENT_MAX]; /* server-level: open, message, close, error */
    bool ws_enabled;                    /* the callbacks are all optional, so none of them tells */
    struct lws_vhost *vhost;
    struct lws_vhost *quic_vhost; /* HTTP/3 (QUIC/UDP) vhost, or NULL if h3 off */
    int vhost_count;              /* live vhosts (1, or 2 with h3); s is released on the last PROTOCOL_DESTROY */
    int port;
    bool closed;
    bool holds_loop; /* from close() until the last vhost is gone */
    uint64_t next_req_id;
    TJSHttpRequest *active_requests; /* uthash table keyed by id */
    TJSWsConnection *websockets;     /* uthash table keyed by wsi, from upgrade() until the connection is gone */
    char *listen_ip;                 /* lws keeps the pointer, as long as the vhost */
    /* TLS data, kept alive for the lifetime of the vhost. */
    char *ssl_cert_mem;
    char *ssl_key_mem;
    char *ssl_ca_mem;
    char *ssl_passphrase;
    char *alpn; /* explicit ALPN protocol list (e.g. "h2"), or NULL for lws default */
    /* Per-server iface label for the QUIC vhost (see the constructor). lws
     * keeps the pointer, so it lives here, as long as the vhost. */
    char quic_iface[32];
} TJSHttpServer;

static void tjs_http_free_write(JSRuntime *rt, TJSHttpPendingWrite *pw) {
    list_del(&pw->link);
    js_free_rt(rt, pw->data);
    js_free_rt(rt, pw);
}

static void tjs_http_free_pending_writes(JSRuntime *rt, TJSHttpRequest *req) {
    struct list_head *el, *el1;
    list_for_each_safe(el, el1, &req->pending_writes) {
        tjs_http_free_write(rt, list_entry(el, TJSHttpPendingWrite, link));
    }
}

static void tjs_http_req_free(JSRuntime *rt, TJSHttpRequest *req) {
    if (!req) {
        return;
    }
    JS_FreeValueRT(rt, req->headers_arr);
    JS_FreeValueRT(rt, req->method);
    JS_FreeValueRT(rt, req->url);
    tbuf_free(&req->body_buf);
    tjs_http_free_pending_writes(rt, req);

    js_free_rt(rt, req);
}

static void tjs_http_end_body_stream(TJSHttpServer *s, uint64_t req_id, bool aborted);

/* The handler may run user code (e.g. close the server), so the wsi may not be used
 * after it. */
static void tjs_http_emit_request_close(TJSHttpServer *s, uint64_t req_id) {
    if (JS_IsFunction(s->ctx, s->request_close_callback)) {
        JSValue arg = JS_NewInt64(s->ctx, req_id);
        tjs_call_handler(s->ctx, s->request_close_callback, 1, &arg);
        JS_FreeValue(s->ctx, arg);
    }
}

/*
 * Detach a request from its wsi and free it: its response is out, or its
 * connection closed. On a keep-alive connection lws may use the wsi for another
 * request.
 */
static void tjs_http_req_remove(TJSHttpServer *s, TJSHttpRequest *req) {
    uint64_t req_id = req->id;
    bool body_cut_off = req->chunked && !req->body_complete;

    HASH_DEL(s->active_requests, req);
    if (lws_wsi_user(req->wsi) == req) {
        lws_set_wsi_user(req->wsi, NULL);
    }
    tjs_http_req_free(JS_GetRuntime(s->ctx), req);

    /* The rest of a streamed body won't get to the handler. Only now, as this
     * runs JS: a handler that answers then must not find the request any more. */
    if (body_cut_off) {
        tjs_http_end_body_stream(s, req_id, true);
    }
}

/* Drop a WebSocket whose handshake did not get to its end. */
static void tjs_http_drop_pending_upgrade(TJSHttpServer *s, struct lws *wsi) {
    TJSWsConnection *ws = NULL;
    HASH_FIND_PTR(s->websockets, &wsi, ws);
    if (ws) {
        HASH_DEL(s->websockets, ws);
        JSValue this_val = ws->this_val;
        ws->this_val = JS_UNDEFINED;
        JS_FreeValue(ws->ctx, this_val);
    }
}

static void tjs_wsconn_finalizer(JSRuntime *rt, JSValue val) {
    TJSWsConnection *ws = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WSCONN));
    if (ws) {
        JS_FreeValueRT(rt, ws->data);
        JS_FreeValueRT(rt, ws->header_names);
        JS_FreeValueRT(rt, ws->header_values);

        tjs__ws_queue_free(rt, &ws->pending_writes);
        tbuf_free(&ws->recv_buf);
        js_free_rt(rt, ws);
    }
}

static void tjs_wsconn_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSWsConnection *ws = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WSCONN));
    if (ws) {
        JS_MarkValue(rt, ws->data, mark_func);
        JS_MarkValue(rt, ws->header_names, mark_func);
        JS_MarkValue(rt, ws->header_values, mark_func);
    }
}

static JSClassDef tjs_wsconn_class = {
    "WsConnection",
    .finalizer = tjs_wsconn_finalizer,
    .gc_mark = tjs_wsconn_mark,
};

static TJSWsConnection *tjs_wsconn_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_WSCONN));
}

/* Clear the JS callbacks at teardown (see TJSHandlePin.detach) so the vhost
 * teardown lws runs while destroying its context dispatches nothing. */
static void tjs_httpserver_detach(TJSHandlePin *pin) {
    TJSHttpServer *s = list_entry(pin, TJSHttpServer, pin);

    JS_FreeValue(s->ctx, s->callback);
    s->callback = JS_UNDEFINED;

    JS_FreeValue(s->ctx, s->body_chunk_callback);
    s->body_chunk_callback = JS_UNDEFINED;

    JS_FreeValue(s->ctx, s->close_callback);
    s->close_callback = JS_UNDEFINED;

    JS_FreeValue(s->ctx, s->request_close_callback);
    s->request_close_callback = JS_UNDEFINED;

    for (int i = 0; i < WS_EVENT_MAX; i++) {
        JS_FreeValue(s->ctx, s->ws_callbacks[i]);
        s->ws_callbacks[i] = JS_UNDEFINED;
    }
}

static void tjs_httpserver_finalizer(JSRuntime *rt, JSValue val) {
    TJSHttpServer *s = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_HTTPSERVER));
    if (s) {
        CHECK(JS_IsUndefined(s->pin.obj));
        JS_FreeValueRT(rt, s->callback);
        JS_FreeValueRT(rt, s->body_chunk_callback);
        JS_FreeValueRT(rt, s->close_callback);
        JS_FreeValueRT(rt, s->request_close_callback);

        for (int i = 0; i < WS_EVENT_MAX; i++) {
            JS_FreeValueRT(rt, s->ws_callbacks[i]);
        }

        TJSHttpRequest *req, *tmp;
        HASH_ITER(hh, s->active_requests, req, tmp) {
            HASH_DEL(s->active_requests, req);
            tjs_http_req_free(rt, req);
        }

        /* Release any pending WS upgrades that never completed. */
        TJSWsConnection *ws, *ws_tmp;
        HASH_ITER(hh, s->websockets, ws, ws_tmp) {
            HASH_DEL(s->websockets, ws);
            JSValue cls_val = ws->this_val;
            ws->this_val = JS_UNDEFINED;
            JS_FreeValueRT(rt, cls_val);
        }

        js_free_rt(rt, s->listen_ip);
        js_free_rt(rt, s->ssl_cert_mem);
        js_free_rt(rt, s->ssl_key_mem);
        js_free_rt(rt, s->ssl_ca_mem);
        js_free_rt(rt, s->ssl_passphrase);
        js_free_rt(rt, s->alpn);

        js_free_rt(rt, s);
    }
}

static void tjs_httpserver_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSHttpServer *s = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_HTTPSERVER));
    if (s) {
        JS_MarkValue(rt, s->callback, mark_func);
        JS_MarkValue(rt, s->body_chunk_callback, mark_func);
        JS_MarkValue(rt, s->close_callback, mark_func);
        JS_MarkValue(rt, s->request_close_callback, mark_func);
        for (int i = 0; i < WS_EVENT_MAX; i++) {
            JS_MarkValue(rt, s->ws_callbacks[i], mark_func);
        }
    }
}

static JSClassDef tjs_httpserver_class = {
    "HttpServer",
    .finalizer = tjs_httpserver_finalizer,
    .gc_mark = tjs_httpserver_mark,
};

static TJSHttpServer *tjs_httpserver_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_HTTPSERVER));
}

static int tjs_http_emit_body_chunk(TJSHttpServer *s, TJSHttpRequest *req, const uint8_t *data, size_t len) {
    JSContext *ctx = s->ctx;
    JSValue cb_args[2];
    cb_args[0] = JS_NewInt64(ctx, req->id);
    cb_args[1] = JS_NewArrayBufferCopy(ctx, data, len);
    tjs_call_handler(ctx, s->body_chunk_callback, 2, cb_args);
    JS_FreeValue(ctx, cb_args[0]);
    JS_FreeValue(ctx, cb_args[1]);
    return 0;
}

/* End a streamed request body. An aborted body must error the stream: ending
 * it normally would hand the handler a truncated body as if it were whole. */
static void tjs_http_end_body_stream(TJSHttpServer *s, uint64_t req_id, bool aborted) {
    JSContext *ctx = s->ctx;
    /* After close() the callbacks are released; JS errors its streams itself. */
    if (!JS_IsFunction(ctx, s->body_chunk_callback)) {
        return;
    }
    JSValue cb_args[3];
    cb_args[0] = JS_NewInt64(ctx, req_id);
    cb_args[1] = JS_NULL;
    cb_args[2] = JS_NewBool(ctx, aborted);
    tjs_call_handler(ctx, s->body_chunk_callback, countof(cb_args), cb_args);
    JS_FreeValue(ctx, cb_args[0]);
}

typedef struct {
    JSContext *ctx;
    struct lws *wsi;
    JSValue arr;
    uint32_t idx;
} TJSHeaderCollectCtx;

static void tjs_http_custom_header_cb(const char *name, int nlen, void *opaque) {
    TJSHeaderCollectCtx *hctx = (TJSHeaderCollectCtx *) opaque;

    int total_len = lws_hdr_custom_length(hctx->wsi, name, nlen);
    if (total_len < 0) {
        return;
    }

    size_t buf_size = (size_t) total_len + 1;
    char *val = js_malloc(hctx->ctx, buf_size);
    if (!val) {
        return;
    }

    int vlen = lws_hdr_custom_copy(hctx->wsi, val, (int) buf_size, name, nlen);
    if (vlen >= 0) {
        /* name includes trailing ':', strip it. */
        int name_len = nlen;
        if (name_len > 0 && name[name_len - 1] == ':') {
            name_len--;
        }
        JS_SetPropertyUint32(hctx->ctx, hctx->arr, hctx->idx++, JS_NewStringLen(hctx->ctx, name, name_len));
        JS_SetPropertyUint32(hctx->ctx, hctx->arr, hctx->idx++, JS_NewStringLen(hctx->ctx, val, vlen));
    }

    js_free(hctx->ctx, val);
}

static JSValue tjs_http_collect_headers(JSContext *ctx, struct lws *wsi) {
    JSValue arr = JS_NewArray(ctx);
    uint32_t idx = 0;

    /* Collect well-known headers via lws token iteration. */
    for (int n = 0; n < WSI_TOKEN_COUNT; n++) {
        const unsigned char *tok_name = lws_token_to_string(n);
        if (!tok_name) {
            continue;
        }
        const char *tn = (const char *) tok_name;
        int tn_len = (int) strlen(tn);
        if (tn_len == 0 || tn[tn_len - 1] != ':') {
            continue;
        }
        /* The length can't tell an empty header from none. */
        char first[1];
        if (lws_hdr_copy_fragment(wsi, first, sizeof(first), n, 0) == -1) {
            continue;
        }
        size_t buf_size = (size_t) lws_hdr_total_length(wsi, n) + 1;
        char *val = js_malloc(ctx, buf_size);
        if (!val) {
            continue;
        }
        if (lws_hdr_copy(wsi, val, (int) buf_size, n) < 0) {
            js_free(ctx, val);
            continue;
        }
        /* Strip trailing colon from token name. */
        JS_SetPropertyUint32(ctx, arr, idx++, JS_NewStringLen(ctx, tn, tn_len - 1));
        JS_SetPropertyUint32(ctx, arr, idx++, JS_NewString(ctx, val));
        js_free(ctx, val);
    }

    /* Collect custom (unknown) headers. */
    TJSHeaderCollectCtx hctx = { .ctx = ctx, .wsi = wsi, .arr = arr, .idx = idx };
    lws_hdr_custom_name_foreach(wsi, tjs_http_custom_header_cb, &hctx);
    return arr;
}

/* Is this request a stream of an HTTP/2 or HTTP/3 connection? */
static bool tjs_http_is_mux(struct lws *wsi) {
    return lws_get_network_wsi(wsi) != wsi;
}

static TJSHttpVersion tjs_http_get_version(TJSHttpServer *s, struct lws *wsi) {
    if (!tjs_http_is_mux(wsi)) {
        char version[16];

        /* lws refuses what isn't HTTP/1.x, and answers a later one as 1.1. */
        return lws_hdr_copy(wsi, version, sizeof(version), WSI_TOKEN_HTTP) > 0 && !strcmp(version, "HTTP/1.0")
                   ? TJS_HTTP_1_0
                   : TJS_HTTP_1_1;
    }
    return s->quic_vhost && lws_get_vhost(wsi) == s->quic_vhost ? TJS_HTTP_3 : TJS_HTTP_2;
}

/* The methods Node takes over HTTP/1.1 (http.METHODS) besides those lws has a
 * token for. It answers any other 400, but takes every one over HTTP/2. */
static const char *const tjs_http_h1_methods[] = {
    "ACL",        "BIND",   "CHECKOUT", "COPY",      "LINK",     "LOCK",      "M-SEARCH", "MERGE",  "MKACTIVITY",
    "MKCALENDAR", "MKCOL",  "MOVE",     "NOTIFY",    "PROPFIND", "PROPPATCH", "PURGE",    "QUERY",  "REBIND",
    "REPORT",     "SEARCH", "SOURCE",   "SUBSCRIBE", "TRACE",    "UNBIND",    "UNLINK",   "UNLOCK", "UNSUBSCRIBE",
};

/* The method of a request as a JS string, or undefined for one that must not
 * reach the handler. method_idx is what lws_http_get_uri_and_method() said. */
static JSValue tjs_http_get_method(JSContext *ctx, struct lws *wsi, int method_idx) {
    /* clang-format off */
    static const char *method_names[] = {
        [LWSHUMETH_GET] = "GET",
        [LWSHUMETH_POST] = "POST",
        [LWSHUMETH_OPTIONS] = "OPTIONS",
        [LWSHUMETH_PUT] = "PUT",
        [LWSHUMETH_PATCH] = "PATCH",
        [LWSHUMETH_DELETE] = "DELETE",
        [LWSHUMETH_CONNECT] = "CONNECT",
        [LWSHUMETH_HEAD] = "HEAD",
    };
    /* clang-format on */

    /* A request gets here with one method and one URI. lws_http_action_request()
     * refuses any other before LWS_CALLBACK_HTTP, and for an upgrade, which does
     * not pass it, the HTTP/1.1 parser does. */
    CHECK_GE(method_idx, 0);

    if (method_idx < (int) countof(method_names)) {
        return JS_NewString(ctx, method_names[method_idx]);
    }

    /* One lws has no token for: it keeps the name, over HTTP/1.1 too. */
    int len = lws_hdr_total_length(wsi, WSI_TOKEN_HTTP_COLON_METHOD);
    CHECK_GT(len, 0);

    char *name = js_malloc(ctx, (size_t) len + 1);
    if (!name) {
        JS_FreeValue(ctx, JS_GetException(ctx));
        return JS_UNDEFINED;
    }
    CHECK_EQ(lws_hdr_copy(wsi, name, len + 1, WSI_TOKEN_HTTP_COLON_METHOD), len);

    bool allowed = tjs_http_is_mux(wsi);
    for (size_t i = 0; !allowed && i < countof(tjs_http_h1_methods); i++) {
        allowed = strcmp(name, tjs_http_h1_methods[i]) == 0;
    }

    JSValue method = allowed ? JS_NewStringLen(ctx, name, len) : JS_UNDEFINED;
    js_free(ctx, name);
    return method;
}

/*
 * Invoke the JS onrequest callback with request data.
 */
static void tjs_http_invoke_handler(TJSHttpServer *s, TJSHttpRequest *req) {
    JSContext *ctx = s->ctx;

    /* Dispatch the request to JS exactly once. Over HTTP/2 a POST drives
     * LWS_CALLBACK_HTTP twice (the bind-for-post step and the action step) and
     * an empty body additionally yields an HTTP_BODY_COMPLETION; without this
     * guard the handler would run more than once and emit duplicate responses
     * on the stream. */
    if (req->dispatched) {
        return;
    }
    req->dispatched = true;

    JSValue args[9];
    args[0] = JS_NewInt64(ctx, req->id);
    args[1] = JS_DupValue(ctx, req->method);
    args[2] = JS_DupValue(ctx, req->url);
    args[3] = JS_DupValue(ctx, req->headers_arr);
    if (req->body_buf.size > 0) {
        args[4] = JS_NewArrayBufferCopy(ctx, req->body_buf.buf, req->body_buf.size);
    } else {
        args[4] = JS_NULL;
    }
    args[5] = JS_NewString(ctx, req->remote_addr);
    args[6] = JS_NewBool(ctx, req->can_upgrade);
    args[7] = JS_NewBool(ctx, req->chunked);
    args[8] = JS_NewString(ctx, tjs_http_version_name(req->http_version));

    tjs_call_handler(ctx, s->callback, countof(args), args);

    for (size_t i = 0; i < countof(args); i++) {
        JS_FreeValue(ctx, args[i]);
    }
}

/*
 * A streaming response (e.g. SSE) may legitimately idle for any length of time
 * between chunks, and tjs.serve puts no idle limit on it. Without this, lws's
 * pending timeouts cut it mid-body: the h1 request-content timeout, the h2/h3
 * response watchdog and, on h2, the connection's keepalive-idle timeout. This
 * clears the stream's timeout and, on a mux stream, keeps the connection
 * immortal while the stream is open.
 *
 * lws_http_mark_sse() is not for HTTP/1.x: lws then closes the connection when
 * anything comes in on it, but that is the client's next request, sent early.
 * Like that function, give the buffer of the headers back (we copied them
 * already), or each open stream would hold one.
 *
 * Only once the request body is complete: lws needs the buffer while it reads
 * an HTTP/1.x body, and would take a new one, with a timeout of its own.
 */
static void tjs_http_mark_stream_idle_ok(TJSHttpRequest *req) {
    if (tjs_http_is_mux(req->wsi)) {
        lws_http_mark_sse(req->wsi);
    } else {
        lws_http_headers_detach(req->wsi);
        lws_set_timeout(req->wsi, NO_PENDING_TIMEOUT, 0);
    }
}

/*
 * The request is fully received and handed to JS: from here on, how long the
 * handler takes to return its Response is not lws's business. Like Node
 * (server.timeout = 0) and Deno, tjs.serve puts no limit on handler time once
 * the request is in. lws arms a request-content timeout "for the content to
 * arrive" and only h1 clears it at body completion, so a bodyless request and
 * every h2/h3 stream would otherwise be cut mid-handler.
 *
 * Once the response has started, lws's response watchdog (or, for a streaming
 * response, tjs_http_mark_stream_idle_ok()) owns the stream and must not be
 * cleared here. Request-receive timeouts stay armed: this runs only when both
 * body_complete and dispatched are set, so a body that is still arriving, or
 * a handler that has not run yet, keeps its timeout.
 *
 * wsi is the callback's wsi, not req->wsi, and the liveness check comes
 * first: invoking the handler can complete the request synchronously — the
 * JS glue sends a buffered response inside tjs_call_handler's microtask
 * drain — which frees req. tjs_http_req_remove clears lws_wsi_user exactly
 * when it frees req, so comparing the user pointer tells us req is still
 * this request's; a completed request has no pending handler left to
 * protect, so skipping it is correct.
 */
static void tjs_http_request_received(struct lws *wsi, TJSHttpRequest *req) {
    if (lws_wsi_user(wsi) != req) {
        return;
    }

    /* Once per request: an h2 empty-body request raises both the no-body
     * HTTP step and BODY_COMPLETION (empty-body-completion-any-method
     * patch). The mark itself is idempotent in lws, but the flag keeps the
     * once-per-request guarantee explicit rather than leaning on lws
     * internals. */
    if (req->request_received || !req->body_complete || !req->dispatched || req->responded) {
        return;
    }
    req->request_received = true;

    if (tjs_http_is_mux(wsi)) {
        /*
         * h2/h3 stream: clearing only the stream timeout would make it
         * "not busy", and the connection's keep-alive idle timer (5 s by
         * default) would then close the whole connection mid-handler. Mark
         * the stream immortal instead: it clears the stream timeout and
         * keeps the connection alive until the stream closes. Safe to
         * detach the header buffer here: txiki copies request headers into
         * req->headers_arr at LWS_CALLBACK_HTTP and never reads lws_hdr_*
         * on this wsi afterwards.
         */
        lws_http_mark_sse(wsi);
    } else {
        lws_set_timeout(wsi, NO_PENDING_TIMEOUT, 0);
    }
}

static int tjs_http_write_head(TJSHttpRequest *req, uint8_t *head, size_t len) {
    unsigned char *p = head + LWS_PRE;
    enum lws_write_protocol wp = LWS_WRITE_HTTP_HEADERS;

    if (req->http_version != TJS_HTTP_2) {
        return lws_write(req->wsi, p, len, wp) < 0 ? -1 : 0;
    }

    /* What doesn't fit in one frame follows in CONTINUATION frames. lws puts the
     * header of each before p, over the end of the one it has just written. */
    while (len > TJS_HTTP_WRITE_CHUNK_SIZE) {
        if (lws_write(req->wsi, p, TJS_HTTP_WRITE_CHUNK_SIZE, wp | LWS_WRITE_NO_FIN) < 0) {
            return -1;
        }
        p += TJS_HTTP_WRITE_CHUNK_SIZE;
        len -= TJS_HTTP_WRITE_CHUNK_SIZE;
        wp = LWS_WRITE_HTTP_HEADERS_CONTINUATION;
    }

    return lws_write(req->wsi, p, len, wp) < 0 ? -1 : 0;
}

/*
 * Write the next piece of a response, or as much of it as the connection can
 * flush per writable callback, and ask for another callback if there is more.
 * Returns 1 if that was the last one, 0 if not, -1 if the connection failed.
 */
static int tjs_http_write_next(JSContext *ctx, TJSHttpRequest *req) {
    struct lws *wsi = req->wsi;

    if (list_empty(&req->pending_writes)) {
        return 0;
    }

    TJSHttpPendingWrite *pw = list_entry(req->pending_writes.next, TJSHttpPendingWrite, link);

    if (pw->is_head) {
        int r = tjs_http_write_head(req, pw->data, pw->len);
        tjs_http_free_write(JS_GetRuntime(ctx), pw);
        if (r) {
            return -1;
        }

        if (req->failed) {
            lws_http_answer_failed(wsi);
            return 0;
        }

        /* No chunk is to come any more if the client has ended its side: lws limits how
         * long it may take nothing then. */
        if (req->streaming && req->body_complete && !req->client_ended) {
            tjs_http_mark_stream_idle_ok(req);
        }

        if (list_empty(&req->pending_writes)) {
            return 0;
        }

        /* Go on with the body: most responses take one callback then. */
        pw = list_entry(req->pending_writes.next, TJSHttpPendingWrite, link);
    }

    size_t to_write = MIN(pw->len - pw->sent, TJS_HTTP_WRITE_CHUNK_SIZE);

    /* Respect the peer's HTTP/2 receive window. lws_write() does NOT clamp to
     * it, so writing past it overruns the window; for a body that spans more
     * than one window that desyncs flow control and the transfer fails (the peer
     * closes the connection mid-response). This mirrors the client tx path
     * (httpclient.c). A zero-length FINAL (END_STREAM) carries no payload and
     * consumes no window, so only clamp when there is data to send. */
    if (to_write > 0) {
        lws_fileofs_t allow = lws_get_peer_write_allowance(wsi);
        if (allow == 0) {
            /* No send credit now; lws re-fires writable on WINDOW_UPDATE. */
            return 0;
        }
        if (allow > 0 && (lws_fileofs_t) to_write > allow) {
            to_write = (size_t) allow;
        }
    }

    /* FINAL only on the piece that carries this chunk's last byte of a final
     * chunk, so h2 sets END_STREAM on the right frame. */
    bool chunk_done = pw->sent + to_write >= pw->len;
    enum lws_write_protocol wp = (pw->is_final && chunk_done) ? LWS_WRITE_HTTP_FINAL : LWS_WRITE_HTTP;

    /* An empty write only says something to a mux stream, that it ends. */
    if (to_write > 0 || tjs_http_is_mux(wsi)) {
        int n = lws_write(wsi, pw->data + LWS_PRE + pw->sent, to_write, wp);
        if (n < 0) {
            return -1;
        }
        pw->sent += (size_t) n;
    }

    bool is_final = false;
    if (pw->sent >= pw->len) {
        is_final = pw->is_final;
        tjs_http_free_write(JS_GetRuntime(ctx), pw);
    }

    if (!list_empty(&req->pending_writes)) {
        lws_callback_on_writable(wsi);
    }

    return is_final;
}

/* Set up the state of the request lws has just got the headers of. Returns NULL if
 * there can't be one, and the connection has to close. */
static TJSHttpRequest *tjs_http_new_request(TJSHttpServer *s, struct lws *wsi) {
    char *uri_ptr = NULL;
    int uri_len = 0;
    int method_idx = lws_http_get_uri_and_method(wsi, &uri_ptr, &uri_len);
    JSValue method = tjs_http_get_method(s->ctx, wsi, method_idx);
    if (JS_IsUndefined(method)) {
        lws_return_http_status(wsi, HTTP_STATUS_BAD_REQUEST, NULL);
        return NULL;
    }

    TJSHttpRequest *req = js_mallocz(s->ctx, sizeof(*req));
    if (!req) {
        JS_FreeValue(s->ctx, method);
        return NULL;
    }

    lws_set_wsi_user(wsi, req);
    init_list_head(&req->pending_writes);
    req->wsi = wsi;
    req->id = s->next_req_id++;
    req->method = method;
    req->url = JS_NewStringLen(s->ctx, uri_ptr, uri_len);
    req->headers_arr = tjs_http_collect_headers(s->ctx, wsi);
    req->http_version = tjs_http_get_version(s, wsi);
    tbuf_init(s->ctx, &req->body_buf);
    lws_get_peer_simple(wsi, req->remote_addr, sizeof(req->remote_addr));

    if (req->http_version == TJS_HTTP_1_0) {
        char connection[20];

        req->h10_keep_alive = lws_hdr_copy(wsi, connection, sizeof(connection), WSI_TOKEN_CONNECTION) > 0 &&
                              !strcasecmp(connection, "keep-alive");
    }

    if (req->http_version < TJS_HTTP_2) {
        /* Also when there is none: that of the last request on the connection
         * goes on if it was answered before its body was complete. */
        lws_set_timer_usecs(wsi,
                            lws_http_request_has_body(wsi) ? TJS_HTTP_REQUEST_TIMEOUT_SECS * LWS_US_PER_SEC
                                                           : LWS_SET_TIMER_USEC_CANCEL);
    }

    HASH_ADD(hh, s->active_requests, id, sizeof(req->id), req);
    return req;
}

static void tjs_wsconn_start_close(TJSWsConnection *ws, int code, const char *reason, size_t len) {
    if (ws->closing.started) {
        return;
    }

    tjs__ws_close_start(&ws->closing, code, reason, len);
    lws_set_timeout(ws->wsi, PENDING_TIMEOUT_USER_OK, TJS_WS_CLOSE_STALL_SECS);
    lws_callback_on_writable(ws->wsi);
}

/*
 * LWS HTTP server callback.
 *
 * Handles both HTTP requests and WebSocket connections (after upgrade).
 * We use lws_set_wsi_user / lws_wsi_user to associate per-connection data
 * (TJSHttpRequest or TJSWsConnection) with each wsi.
 * After upgrade, lws rebinds to protocol[0] (this callback) so WS reason
 * codes (ESTABLISHED, RECEIVE, SERVER_WRITEABLE, CLOSED) fire here.
 */
static int tjs_http_callback(struct lws *wsi, enum lws_callback_reasons reason, void *user, void *in, size_t len) {
    /* Get the server from the vhost user pointer. */
    TJSHttpServer *s = NULL;
    struct lws_vhost *vh = lws_get_vhost(wsi);
    if (vh) {
        s = (TJSHttpServer *) lws_get_vhost_user(vh);
    }

    /* If the server is gone, reject everything. */
    if (!s) {
        return 0;
    }


    /* If the server is closed, still allow cleanup callbacks through. */
    if (s->closed) {
        switch (reason) {
            case LWS_CALLBACK_CLOSING_HTTP:
            case LWS_CALLBACK_CLOSED_HTTP:
            case LWS_CALLBACK_WSI_DESTROY:
            case LWS_CALLBACK_PROTOCOL_DESTROY:
            /* The WebSockets still get closed in good order. */
            case LWS_CALLBACK_ADD_HEADERS:
            case LWS_CALLBACK_ESTABLISHED:
            case LWS_CALLBACK_SERVER_WRITEABLE:
            case LWS_CALLBACK_WS_PEER_INITIATED_CLOSE:
            case LWS_CALLBACK_WS_PEER_CLOSE_ACK:
            case LWS_CALLBACK_CLOSED:
                break;
            case LWS_CALLBACK_HTTP_CONFIRM_UPGRADE:
                /* 0 would have lws accept it. */
                return -1;
            case LWS_CALLBACK_TIMER:
                /* Not in good order any more. */
                lws_wsi_close(wsi, LWS_TO_KILL_ASYNC);
                return 0;
            default:
                return 0;
        }
    }

    switch (reason) {
        /*
         * WebSocket callbacks (after upgrade).
         */
        case LWS_CALLBACK_ADD_HEADERS: {
            /* Add custom headers to the 101 upgrade response. */
            TJSWsConnection *ws = NULL;
            HASH_FIND_PTR(s->websockets, &wsi, ws);
            if (!ws || !JS_IsArray(ws->header_names)) {
                break;
            }

            struct lws_process_html_args *args = (struct lws_process_html_args *) in;
            unsigned char **p = (unsigned char **) &args->p;
            unsigned char *end = (unsigned char *) args->p + args->max_len;
            JSContext *ctx = ws->ctx;
            int64_t n_headers;
            JS_GetLength(ctx, ws->header_names, &n_headers);

            for (int64_t i = 0; i < n_headers; i++) {
                JSValue js_name = JS_GetPropertyUint32(ctx, ws->header_names, i);
                JSValue js_value = JS_GetPropertyUint32(ctx, ws->header_values, i);

                const char *name = JS_ToCString(ctx, js_name);
                const char *value = JS_ToCString(ctx, js_value);
                JS_FreeValue(ctx, js_name);
                JS_FreeValue(ctx, js_value);

                if (!name || !value) {
                    JS_FreeCString(ctx, name);
                    JS_FreeCString(ctx, value);
                    return -1;
                }

                /* A client that offered no subprotocols has to fail the connection
                 * if it gets one, and any client if that is empty. */
                if (!strcasecmp(name, "sec-websocket-protocol:") &&
                    (!*value || lws_hdr_total_length(wsi, WSI_TOKEN_PROTOCOL) <= 0)) {
                    JS_FreeCString(ctx, name);
                    JS_FreeCString(ctx, value);
                    continue;
                }

                int r = lws_add_http_header_by_name(wsi,
                                                    (const unsigned char *) name,
                                                    (const unsigned char *) value,
                                                    (int) strlen(value),
                                                    p,
                                                    end);
                JS_FreeCString(ctx, name);
                JS_FreeCString(ctx, value);

                if (r) {
                    return -1;
                }
            }

            /* Headers consumed, release them. */
            JS_FreeValue(ctx, ws->header_names);
            JS_FreeValue(ctx, ws->header_values);
            ws->header_names = JS_UNDEFINED;
            ws->header_values = JS_UNDEFINED;
            break;
        }

        case LWS_CALLBACK_ESTABLISHED: {
            TJSWsConnection *ws = NULL;
            HASH_FIND_PTR(s->websockets, &wsi, ws);
            if (!ws) {
                return -1;
            }
            ws->established = true;
            lws_set_wsi_user(wsi, ws);
            tjs__lws_conn_ref(ws->ctx);

            if (JS_IsFunction(ws->ctx, s->ws_callbacks[WS_EVENT_OPEN])) {
                JSValue arg = JS_DupValue(ws->ctx, ws->this_val);
                tjs_call_handler(ws->ctx, s->ws_callbacks[WS_EVENT_OPEN], 1, &arg);
                JS_FreeValue(ws->ctx, arg);
            }

            /* The fetch handler can have closed the server after it called upgrade(). */
            if (s->closed) {
                tjs_wsconn_start_close(ws, LWS_CLOSE_STATUS_GOINGAWAY, "", 0);
            }
            return 0;
        }

        case LWS_CALLBACK_RECEIVE: {
            TJSWsConnection *ws = (TJSWsConnection *) lws_wsi_user(wsi);
            if (!ws) {
                return -1;
            }
            if (ws->closing.started) {
                /* lws drops what comes once our Close frame is out, so do the same
                 * while messages still go ahead of it. */
                return 0;
            }

            bool is_binary = (bool) lws_frame_is_binary(wsi);
            bool is_first = (bool) lws_is_first_fragment(wsi);
            bool is_final = (bool) lws_is_final_fragment(wsi);

            if (is_first) {
                ws->recv_buf.size = 0;
                ws->recv_is_binary = is_binary;
            }

            tbuf_put(&ws->recv_buf, in, len);

            if (is_final && lws_remaining_packet_payload(wsi) == 0) {
                JSValue args[2];
                args[0] = JS_DupValue(ws->ctx, ws->this_val);
                if (ws->recv_is_binary) {
                    args[1] = JS_NewArrayBufferCopy(ws->ctx, ws->recv_buf.buf, ws->recv_buf.size);
                } else {
                    args[1] = JS_NewStringLen(ws->ctx, (const char *) ws->recv_buf.buf, ws->recv_buf.size);
                }
                if (JS_IsFunction(ws->ctx, s->ws_callbacks[WS_EVENT_MESSAGE])) {
                    tjs_call_handler(ws->ctx, s->ws_callbacks[WS_EVENT_MESSAGE], 2, args);
                }
                JS_FreeValue(ws->ctx, args[0]);
                JS_FreeValue(ws->ctx, args[1]);
                ws->recv_buf.size = 0;
            }
            return 0;
        }

        case LWS_CALLBACK_SERVER_WRITEABLE: {
            TJSWsConnection *ws = (TJSWsConnection *) lws_wsi_user(wsi);
            if (!ws) {
                break;
            }

            if (!list_empty(&ws->pending_writes)) {
                if (tjs__ws_queue_send(ws->ctx, &ws->pending_writes, wsi)) {
                    return -1;
                }
                if (!list_empty(&ws->pending_writes) || ws->closing.started) {
                    lws_callback_on_writable(wsi);
                }
                if (ws->closing.started) {
                    lws_set_timeout(wsi, PENDING_TIMEOUT_USER_OK, TJS_WS_CLOSE_STALL_SECS);
                }
            } else if (ws->closing.started) {
                /* No LWS_WS_CLOSE_WAIT_RX: this has to get rid of a client that goes on
                 * sending instead of answering. */
                return tjs__ws_close_send(&ws->closing, wsi, LWS_WS_CLOSE_WAIT_TX);
            }
            return 0;
        }

        case LWS_CALLBACK_WS_TX_PROGRESS: {
            TJSWsConnection *ws = (TJSWsConnection *) lws_wsi_user(wsi);
            if (ws && ws->closing.started) {
                lws_set_timeout(wsi, PENDING_TIMEOUT_USER_OK, TJS_WS_CLOSE_STALL_SECS);
            }
            return 0;
        }

        case LWS_CALLBACK_WS_PEER_INITIATED_CLOSE: {
            TJSWsConnection *ws = (TJSWsConnection *) lws_wsi_user(wsi);
            if (!ws) {
                return 0;
            }

            tjs__ws_close_receive(&ws->closing, in, len);
            ws->closing.started = true;
            lws_ws_hold_close_answer(wsi, 1);
            lws_set_timeout(wsi, PENDING_TIMEOUT_USER_OK, TJS_WS_CLOSE_STALL_SECS);
            return 0;
        }

        case LWS_CALLBACK_WS_PEER_CLOSE_ACK: {
            TJSWsConnection *ws = (TJSWsConnection *) lws_wsi_user(wsi);
            /* An answer to a close that lws started, for the client broke the
             * protocol, does not make it a clean one. */
            if (ws && ws->closing.sent) {
                tjs__ws_close_receive(&ws->closing, in, len);
            }
            return 0;
        }

        case LWS_CALLBACK_CLOSED: {
            TJSWsConnection *ws = (TJSWsConnection *) lws_wsi_user(wsi);
            if (!ws) {
                return 0;
            }

            ws->wsi = NULL;
            HASH_DEL(s->websockets, ws);

            if (JS_IsFunction(ws->ctx, s->ws_callbacks[WS_EVENT_CLOSE])) {
                JSValue args[4];
                args[0] = JS_DupValue(ws->ctx, ws->this_val);
                tjs__ws_close_result(ws->ctx, &ws->closing, args + 1);
                tjs_call_handler(ws->ctx, s->ws_callbacks[WS_EVENT_CLOSE], 3, args);
                for (int i = 0; i < 4; i++) {
                    JS_FreeValue(ws->ctx, args[i]);
                }
            }

            tjs__lws_conn_unref(ws->ctx);

            JSValue cls_val = ws->this_val;
            ws->this_val = JS_UNDEFINED;
            JS_FreeValue(ws->ctx, cls_val);
            return 0;
        }

        /*
         * HTTP callbacks.
         */
        case LWS_CALLBACK_HTTP_CONFIRM_UPGRADE: {
            /* More than 0 has lws go on with LWS_CALLBACK_HTTP, as if there was no
             * Upgrade header. It asks for "h2c" too, which the handler must not
             * get to accept: that is another HTTP connection, past whatever a
             * proxy in front of us would have to say to its requests. */
            if (!s->ws_enabled || strcasecmp((const char *) in, "websocket")) {
                return 1;
            }

            TJSHttpRequest *req = tjs_http_new_request(s, wsi);
            if (!req) {
                return -1;
            }

            /* lws has no upgrade with a body. */
            req->body_complete = true;
            req->can_upgrade = true;
            tjs_http_invoke_handler(s, req);
            req->can_upgrade = false;

            if (!req->upgraded) {
                return 1;
            }

            tjs_http_req_remove(s, req);
            return 0; /* lws sends the 101 */
        }

        case LWS_CALLBACK_HTTP: {
            /* The handler has it already if it was about an upgrade that the
             * handler did not take, or if this is the second time: over HTTP/2 a
             * POST drives LWS_CALLBACK_HTTP twice (the bind-for-post step and
             * the action step). (wsi user is cleared when a request completes,
             * so a genuine new request on a kept-alive connection still starts
             * with no user pointer and is handled normally.) */
            TJSHttpRequest *req = (TJSHttpRequest *) lws_wsi_user(wsi);
            if (req) {
                tjs_http_request_received(wsi, req);
                return 0;
            }

            req = tjs_http_new_request(s, wsi);
            if (!req) {
                return -1;
            }

            int has_te = lws_hdr_total_length(wsi, WSI_TOKEN_HTTP_TRANSFER_ENCODING);

            /* A message carrying both Content-Length and Transfer-Encoding is
             * ambiguous (RFC 9112 § 6.1, request smuggling); lws rejects it in
             * its own parser before this callback, so we need not re-check here.
             * Only "chunked" is a recognized transfer coding. lws already
             * answers any other h1 Transfer-Encoding with 501 before this
             * callback (h2/h3 refuse TE at their framing layer), so this is
             * a backstop that should not normally fire. */
            if (has_te > 0) {
                char te[32];
                int te_len = lws_hdr_copy(wsi, te, sizeof(te), WSI_TOKEN_HTTP_TRANSFER_ENCODING);
                if (te_len <= 0 || strcasecmp(te, "chunked") != 0) {
                    lws_return_http_status(wsi, HTTP_STATUS_BAD_REQUEST, NULL);
                    return -1;
                }
            }

            if (!lws_http_request_has_body(wsi)) {
                req->body_complete = true;
                tjs_http_invoke_handler(s, req);
                tjs_http_request_received(wsi, req);
                return 0;
            }

            /* A body with a Content-Length is collected before the handler is
             * invoked. Any other ends with an h1 last-chunk or with the h2/h3
             * stream, so invoke the handler now and stream the body to it. */
            req->chunked = lws_hdr_total_length(wsi, WSI_TOKEN_HTTP_CONTENT_LENGTH) <= 0;

            /* lws would keep the buffer of the headers until the body is complete. All
             * connections share these, and a few clients could take every one. */
            if (tjs_http_is_mux(wsi)) {
                lws_http_headers_detach(wsi);
            }

            if (req->chunked) {
                tjs_http_invoke_handler(s, req);
            }
            return 0;
        }

        case LWS_CALLBACK_HTTP_BODY: {
            TJSHttpRequest *req = (TJSHttpRequest *) lws_wsi_user(wsi);
            if (!req) {
                return -1;
            }

            if (!req->chunked) {
                /* Non-chunked: accumulate as-is. */
                tbuf_put(&req->body_buf, in, len);
                return 0;
            }

            /* lws (>= 5.1, upstream 312615fcb) has de-chunked this: it is the
             * decoded payload, at most one read's worth, so the chunk size
             * never drives an allocation here. The last-chunk raises
             * LWS_CALLBACK_HTTP_BODY_COMPLETION. */
            if (len > 0) {
                tjs_http_emit_body_chunk(s, req, in, len);
            }
            return 0;
        }

        case LWS_CALLBACK_HTTP_BODY_COMPLETION: {
            TJSHttpRequest *req = (TJSHttpRequest *) lws_wsi_user(wsi);
            if (!req) {
                return -1;
            }

            if (req->http_version < TJS_HTTP_2) {
                lws_set_timer_usecs(wsi, LWS_SET_TIMER_USEC_CANCEL);
            }

            if (req->chunked) {
                if (req->streaming) {
                    tjs_http_mark_stream_idle_ok(req);
                }

                /* The handler already runs (it was invoked at the head, to
                 * stream the body): end its body stream instead. */
                req->body_complete = true;
                tjs_http_end_body_stream(s, req->id, false);
                tjs_http_request_received(wsi, req);
                return 0;
            }

            req->body_complete = true;
            tjs_http_invoke_handler(s, req);
            tjs_http_request_received(wsi, req);
            return 0;
        }

        case LWS_CALLBACK_HTTP_WRITEABLE: {
            TJSHttpRequest *req = (TJSHttpRequest *) lws_wsi_user(wsi);
            if (!req) {
                return 0;
            }

            if (!req->written) {
                int r = tjs_http_write_next(s->ctx, req);
                bool is_last = r > 0 || (req->client_ended && list_empty(&req->pending_writes));
                if (r < 0 || !is_last) {
                    return r;
                }
                req->written = true;
            }

            if (req->close_after && lws_partial_buffered(wsi)) {
                /* lws gives the client 5 s for this once we close. */
                lws_callback_on_writable(wsi);
                return 0;
            }

            /* lws_http_transaction_completed() would wait for the rest of an upload. */
            int must_close = req->close_after || lws_http_transaction_completed(wsi);
            tjs_http_req_remove(s, req);
            return must_close ? -1 : 0;
        }

        case LWS_CALLBACK_TIMER: {
            /* An HTTP/1.x client takes too long for the body of its request. */
            TJSHttpRequest *req = (TJSHttpRequest *) lws_wsi_user(wsi);
            if (req && !req->responded) {
                lws_return_http_status(wsi, HTTP_STATUS_REQUEST_TIMEOUT, NULL);
            }
            return -1;
        }

        case LWS_CALLBACK_WSI_DESTROY:
            /* The handshake can fail after the handler took the upgrade. Another
             * connection may get the address of this one. */
            tjs_http_drop_pending_upgrade(s, wsi);
            return 0;

        /* The second one may only come once the client has ended the connection too. The
         * handler must not wait for that to hear that its request is cut off. */
        case LWS_CALLBACK_CLOSING_HTTP:
        case LWS_CALLBACK_CLOSED_HTTP: {
            TJSHttpRequest *req = (TJSHttpRequest *) lws_wsi_user(wsi);
            if (!req) {
                return 0;
            }

            uint64_t req_id = req->id;
            tjs_http_req_remove(s, req);
            tjs_http_emit_request_close(s, req_id);
            return 0;
        }

        /* The client may still read, as "nc -N" does, or it may be gone, which looks the
         * same. Like Node, send it what there is by now. To wait for what comes later could
         * be forever: nothing would tell an idle stream that its client is gone. */
        case LWS_CALLBACK_HTTP_PEER_ENDED: {
            TJSHttpRequest *req = (TJSHttpRequest *) lws_wsi_user(wsi);
            if (!req || !req->responded || req->failed) {
                return 0;
            }
            if (req->client_ended) {
                return 1;
            }

            uint64_t req_id = req->id;
            bool body_cut_off = req->chunked && !req->body_complete;
            bool response_cut_off = !req->ended;

            req->client_ended = true;
            req->close_after = true;
            lws_callback_on_writable(wsi);

            /* These run JS, which may close the server: req may not be used after them. */
            if (body_cut_off) {
                tjs_http_end_body_stream(s, req_id, true);
            }
            if (response_cut_off) {
                tjs_http_emit_request_close(s, req_id);
            }
            return 1;
        }

        case LWS_CALLBACK_PROTOCOL_DESTROY: {
            /* Fired once per vhost whose protocol lws actually initialized.
             * With HTTP/3 the server owns two vhosts (TCP + QUIC), both bound to
             * this protocol/user; release s only after the last one is gone, or
             * the second teardown reads freed memory. Every vhost of a server
             * reports here, because tjs__lws_init() has lws initialize the
             * protocols of a vhost as soon as it is created. */
            if (--s->vhost_count > 0) {
                return 0;
            }

            for (int i = 0; i < WS_EVENT_MAX; i++) {
                JS_FreeValue(s->ctx, s->ws_callbacks[i]);
                s->ws_callbacks[i] = JS_UNDEFINED;
            }

            /* We are inside lws's vhost teardown: onClose must not re-enter lws
             * (e.g. create a vhost), so the JS side defers its work. */
            if (JS_IsFunction(s->ctx, s->close_callback)) {
                JSValue cb = s->close_callback;
                s->close_callback = JS_UNDEFINED;
                tjs_call_handler(s->ctx, cb, 0, NULL);
                JS_FreeValue(s->ctx, cb);
            }
            if (s->holds_loop) {
                s->holds_loop = false;
                tjs__lws_conn_unref(s->ctx);
            }
            tjs__handle_unpin(s->ctx, &s->pin);
            return 0;
        }

        default:
            break;
    }

    return 0;
}

/*
 * Find a request by ID in the server's active requests hash table. Once the client has
 * ended its side, nothing can be added to its response any more.
 */
static TJSHttpRequest *tjs_http_find_request(TJSHttpServer *s, uint64_t req_id) {
    TJSHttpRequest *req = NULL;
    HASH_FIND(hh, s->active_requests, &req_id, sizeof(req_id), req);
    return req && !req->client_ended ? req : NULL;
}

/*
 * HttpServer.prototype.acceptUpgrade(requestId, data, headerNames, headerValues)
 *
 * Called from JS server.upgrade(). Allocates a TJSWsConnection for the request, and
 * adds it to the websockets hash.
 */
static JSValue tjs_httpserver_accept_upgrade(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSHttpServer *s = tjs_httpserver_get(ctx, this_val);
    if (!s) {
        return JS_FALSE;
    }

    int64_t req_id;
    if (JS_ToInt64(ctx, &req_id, argv[0])) {
        return JS_EXCEPTION;
    }

    TJSHttpRequest *req = tjs_http_find_request(s, req_id);
    if (!req || !req->can_upgrade || s->closed) {
        return JS_FALSE;
    }

    TJSWsConnection *ws = js_mallocz(ctx, sizeof(*ws));
    if (!ws) {
        return JS_EXCEPTION;
    }

    ws->ctx = ctx;
    ws->this_val = JS_UNDEFINED;
    ws->wsi = req->wsi;
    ws->data = JS_DupValue(ctx, argv[1]);
    ws->header_names = JS_UNDEFINED;
    ws->header_values = JS_UNDEFINED;
    tbuf_init(ctx, &ws->recv_buf);
    init_list_head(&ws->pending_writes);

    /* Optional header arrays (argv[2] = names, argv[3] = values). */
    if (argc > 3 && JS_IsArray(argv[2])) {
        ws->header_names = JS_DupValue(ctx, argv[2]);
        ws->header_values = JS_DupValue(ctx, argv[3]);
    }

    /* Create JS object. */
    JSValue ws_obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_WSCONN));
    if (JS_IsException(ws_obj)) {
        JS_FreeValue(ctx, ws->data);
        tbuf_free(&ws->recv_buf);
        js_free(ctx, ws);
        return JS_EXCEPTION;
    }
    JS_SetOpaque(ws_obj, ws);
    ws->this_val = JS_DupValue(ctx, ws_obj);

    lws_strncpy(ws->remote_addr, req->remote_addr, sizeof(ws->remote_addr));

    req->can_upgrade = false;
    req->upgraded = true;

    HASH_ADD_PTR(s->websockets, wsi, ws);
    JS_FreeValue(ctx, ws_obj);
    return JS_TRUE;
}

static bool tjs_http_is_in_use(TJSRuntime *qrt, const char *listen_ip, int port) {
    struct list_head *el;
    list_for_each(el, &qrt->handle_pins) {
        TJSHandlePin *pin = list_entry(el, TJSHandlePin, link);
        if (pin->detach != tjs_httpserver_detach) {
            continue;
        }
        TJSHttpServer *s = list_entry(pin, TJSHttpServer, pin);
        if (!s->closed && s->port == port && !strcmp(s->listen_ip, listen_ip)) {
            return true;
        }
    }
    return false;
}

/*
 * HttpServer constructor: new HttpServer(options)
 *
 * Options object (constructed by JS layer, properties are guaranteed):
 *   port: number
 *   listenIp: string
 *   onRequest: function
 *   wsEnabled: boolean      (whether to take WebSocket upgrades)
 *   wsOpen: function | null
 *   wsMessage: function | null
 *   wsClose: function | null
 *   wsError: function | null
 *   certPem: string | null  (TLS certificate PEM)
 *   keyPem: string | null   (TLS private key PEM)
 *   caPem: string | null    (TLS CA certificate PEM, for client cert verification)
 *   passphrase: string | null (passphrase for encrypted private key)
 *   requestCert: boolean    (require client certificate)
 */
static JSValue tjs_httpserver_constructor(JSContext *ctx, JSValue new_target, int argc, JSValue *argv) {
    JSValue options = argv[0];

    JSValue js_port = JS_GetPropertyStr(ctx, options, "port");
    uint16_t port;
    int r = tjs_to_port(ctx, js_port, &port);
    JS_FreeValue(ctx, js_port);
    if (r != 0) {
        return JS_EXCEPTION;
    }

    JSValue js_listen_ip = JS_GetPropertyStr(ctx, options, "listenIp");
    const char *listen_ip = tjs_to_cstring_without_nul(ctx, js_listen_ip, "listenIp");
    JS_FreeValue(ctx, js_listen_ip);
    if (!listen_ip) {
        return JS_EXCEPTION;
    }

    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_HTTPSERVER));
    if (JS_IsException(obj)) {
        JS_FreeCString(ctx, listen_ip);
        return obj;
    }

    TJSHttpServer *s = js_mallocz(ctx, sizeof(*s));
    if (!s) {
        JS_FreeCString(ctx, listen_ip);
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    s->listen_ip = js_strdup(ctx, listen_ip);
    JS_FreeCString(ctx, listen_ip);
    if (!s->listen_ip) {
        js_free(ctx, s);
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    s->ctx = ctx;
    s->callback = JS_UNDEFINED;
    s->body_chunk_callback = JS_UNDEFINED;
    s->close_callback = JS_UNDEFINED;
    s->request_close_callback = JS_UNDEFINED;
    s->pin.obj = JS_UNDEFINED;
    s->pin.detach = tjs_httpserver_detach;
    for (int i = 0; i < WS_EVENT_MAX; i++) {
        s->ws_callbacks[i] = JS_UNDEFINED;
    }
    s->active_requests = NULL;
    s->ssl_cert_mem = NULL;
    s->ssl_key_mem = NULL;
    s->ssl_ca_mem = NULL;
    s->ssl_passphrase = NULL;
    s->alpn = NULL;

    /* Required properties — JS layer guarantees these. */
    JSValue js_callback = JS_GetPropertyStr(ctx, options, "onRequest");
    CHECK(JS_IsFunction(ctx, js_callback));
    s->callback = js_callback; /* already a new reference from GetPropertyStr */
    s->port = port;

    /* Body chunk callback for streaming request bodies (required). */
    JSValue js_body_chunk = JS_GetPropertyStr(ctx, options, "onBodyChunk");
    CHECK(JS_IsFunction(ctx, js_body_chunk));
    s->body_chunk_callback = js_body_chunk;

    JSValue js_request_close = JS_GetPropertyStr(ctx, options, "onRequestClose");
    if (JS_IsFunction(ctx, js_request_close)) {
        s->request_close_callback = js_request_close;
    } else {
        JS_FreeValue(ctx, js_request_close);
    }

    /* Close callback, fired once lws is fully done draining the vhost
     * (i.e. LWS_CALLBACK_PROTOCOL_DESTROY). */
    JSValue js_close = JS_GetPropertyStr(ctx, options, "onClose");
    if (JS_IsFunction(ctx, js_close)) {
        s->close_callback = js_close;
    } else {
        JS_FreeValue(ctx, js_close);
    }

    JSValue js_ws_enabled = JS_GetPropertyStr(ctx, options, "wsEnabled");
    s->ws_enabled = JS_ToBool(ctx, js_ws_enabled);
    JS_FreeValue(ctx, js_ws_enabled);

    /* WS callbacks (may be null). */
    static const char *ws_prop_names[] = { "wsOpen", "wsMessage", "wsClose", "wsError" };
    for (int i = 0; i < WS_EVENT_MAX; i++) {
        JSValue cb = JS_GetPropertyStr(ctx, options, ws_prop_names[i]);
        if (JS_IsFunction(ctx, cb)) {
            s->ws_callbacks[i] = cb;
        } else {
            JS_FreeValue(ctx, cb);
        }
    }

    /* Optional TLS options. */
    JSValue js_cert = JS_GetPropertyStr(ctx, options, "certPem");
    JSValue js_key = JS_GetPropertyStr(ctx, options, "keyPem");

    bool use_tls = JS_IsString(js_cert) && JS_IsString(js_key);
    bool want_http3 = false;
    uint64_t tls_options = 0; /* lws options of every vhost that does TLS */

    if (use_tls) {
        tls_options = LWS_SERVER_OPTION_DO_SSL_GLOBAL_INIT;

        const char *cert_str = JS_ToCString(ctx, js_cert);
        const char *key_str = JS_ToCString(ctx, js_key);
        CHECK_NOT_NULL(cert_str);
        CHECK_NOT_NULL(key_str);

        s->ssl_cert_mem = js_strdup(ctx, cert_str);
        s->ssl_key_mem = js_strdup(ctx, key_str);
        JS_FreeCString(ctx, cert_str);
        JS_FreeCString(ctx, key_str);

        /* CA certificate for client cert verification. */
        JSValue js_ca = JS_GetPropertyStr(ctx, options, "caPem");
        if (JS_IsString(js_ca)) {
            const char *ca_str = JS_ToCString(ctx, js_ca);
            CHECK_NOT_NULL(ca_str);
            s->ssl_ca_mem = js_strdup(ctx, ca_str);
            JS_FreeCString(ctx, ca_str);
        }
        JS_FreeValue(ctx, js_ca);

        /* Passphrase for encrypted private key. */
        JSValue js_passphrase = JS_GetPropertyStr(ctx, options, "passphrase");
        if (JS_IsString(js_passphrase)) {
            const char *pp_str = JS_ToCString(ctx, js_passphrase);
            CHECK_NOT_NULL(pp_str);
            s->ssl_passphrase = js_strdup(ctx, pp_str);
            JS_FreeCString(ctx, pp_str);
        }
        JS_FreeValue(ctx, js_passphrase);

        /* Client certificate requirement. */
        JSValue js_request_cert = JS_GetPropertyStr(ctx, options, "requestCert");
        if (JS_ToBool(ctx, js_request_cert)) {
            tls_options |= LWS_SERVER_OPTION_REQUIRE_VALID_OPENSSL_CLIENT_CERT;
        }
        JS_FreeValue(ctx, js_request_cert);

        /* Explicit ALPN protocol list to advertise, e.g. "h2" to require
         * HTTP/2. Without it the TCP vhost offers "h2,http/1.1". */
        JSValue js_alpn = JS_GetPropertyStr(ctx, options, "alpn");
        if (JS_IsString(js_alpn)) {
            const char *alpn_str = JS_ToCString(ctx, js_alpn);
            CHECK_NOT_NULL(alpn_str);
            s->alpn = js_strdup(ctx, alpn_str);
            JS_FreeCString(ctx, alpn_str);
        }
        JS_FreeValue(ctx, js_alpn);

        /* Serve HTTP/3 over QUIC (UDP) on the same port. Requires TLS (QUIC is
         * always TLS 1.3). The TCP vhost keeps serving h1/h2 and advertises h3
         * to clients via an Alt-Svc response header. */
        JSValue js_http3 = JS_GetPropertyStr(ctx, options, "http3");
        want_http3 = JS_ToBool(ctx, js_http3);
        JS_FreeValue(ctx, js_http3);
    }

    JS_FreeValue(ctx, js_cert);
    JS_FreeValue(ctx, js_key);

    JS_SetOpaque(obj, s);

    /* Create lws vhost for this server. */
    struct lws_context *lws_ctx = tjs__lws_get_context(ctx);
    if (!lws_ctx) {
        JS_FreeValue(ctx, obj);
        return JS_ThrowPlainError(ctx, "failed to get lws context");
    }
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    /* lws has vhosts with the same iface and port share a listening socket, for
     * virtual hosting. The first server would get all the requests. */
    if (port != 0 && tjs_http_is_in_use(qrt, s->listen_ip, port)) {
        JS_FreeValue(ctx, obj);
        return tjs_throw_errno(ctx, UV_EADDRINUSE);
    }

    struct lws_protocols protocols[] = {
        { .name = TJS_HTTP_PROTOCOL_NAME,
          .callback = tjs_http_callback,
          .per_session_data_size = 0,
          .rx_buffer_size = 0 },
        LWS_PROTOCOL_LIST_TERM,
    };

    struct lws_context_creation_info vhost_info;
    memset(&vhost_info, 0, sizeof(vhost_info));
    vhost_info.port = port;
    vhost_info.iface = s->listen_ip;
    vhost_info.protocols = protocols;
    vhost_info.user = s;
    vhost_info.vhost_name = "tjs-http-server";
    vhost_info.log_cx = &qrt->lws.log_cx;
    /* Without it, lws starts the server although it can't listen, and tries again later. */
    vhost_info.options = tls_options | LWS_SERVER_OPTION_FAIL_UPON_UNABLE_TO_BIND;
    /* lws >= 5.1 cuts a request body that falls below a minimum rate after a
     * grace period; keep uploads unlimited, as they always were. */
    vhost_info.http_body_min_rate = LWS_HTTP_BODY_MIN_RATE_NONE;
    vhost_info.server_any_http_method = 1;
    /* Decoded, a "%26" or "%23" could not be told from the '&' or '#' that takes
     * a URL apart. */
    vhost_info.server_raw_uri = 1;
    vhost_info.server_upgrade_optional = 1;
    vhost_info.server_app_subprotocol = 1;
    vhost_info.server_no_pipeline_limit = 1;
    vhost_info.timeout_secs_ah_idle = TJS_HTTP_HEADERS_TIMEOUT_SECS;
    vhost_info.http_body_piece_secs = LWS_HTTP_BODY_PIECE_SECS_NONE;
    vhost_info.no_extended_connect = 1;

    /* Configure TLS if cert/key were provided. */
    if (use_tls) {
        vhost_info.server_ssl_cert_mem = s->ssl_cert_mem;
        vhost_info.server_ssl_cert_mem_len = (unsigned int) strlen(s->ssl_cert_mem);
        vhost_info.server_ssl_private_key_mem = s->ssl_key_mem;
        vhost_info.server_ssl_private_key_mem_len = (unsigned int) strlen(s->ssl_key_mem);

        if (s->ssl_ca_mem) {
            vhost_info.server_ssl_ca_mem = s->ssl_ca_mem;
            vhost_info.server_ssl_ca_mem_len = (unsigned int) strlen(s->ssl_ca_mem);
        }

        if (s->ssl_passphrase) {
            vhost_info.ssl_private_key_password = s->ssl_passphrase;
        }

        /* lws derives its default ALPN list from the enabled roles, which on an
         * HTTP/3-capable build offers h3 and WebTransport over TCP, where
         * neither can exist.  h3 is served on the separate QUIC vhost below. */
        vhost_info.alpn = s->alpn ? s->alpn : "h2,http/1.1";
    }

    s->vhost = lws_create_vhost(lws_ctx, &vhost_info);

    if (!s->vhost) {
        JS_FreeValue(ctx, obj);
        return JS_ThrowPlainError(ctx, "failed to create HTTP server vhost");
    }

    /* Get the actual port (in case port 0 was used for auto-assignment). */
    s->port = lws_get_vhost_port(s->vhost);
    s->vhost_count = 1;

    /* HTTP/3: a second vhost bound to the QUIC role serves h3 over a UDP socket
     * on the same port. lws does not open a UDP listener from vhost_info.port,
     * so we create a no-TCP-listener vhost and adopt the UDP socket explicitly.
     * It shares the server's protocols/user, cert, key and client certificate
     * policy with the TCP vhost, which advertises h3 to clients via an Alt-Svc
     * header. */
    if (want_http3) {
        /* A wildcard bind address must be passed as NULL: lws_create_adopt_udp
         * would otherwise try to resolve the literal string. */
        const char *udp_ads = s->listen_ip;
        if (!udp_ads[0] || !strcmp(udp_ads, "0.0.0.0") || !strcmp(udp_ads, "::")) {
            udp_ads = NULL;
        }

        struct lws_context_creation_info qinfo;
        memset(&qinfo, 0, sizeof(qinfo));
        qinfo.port = CONTEXT_PORT_NO_LISTEN_SERVER;
        qinfo.protocols = protocols;
        qinfo.user = s;
        qinfo.vhost_name = "tjs-http-server-h3";
        qinfo.log_cx = &qrt->lws.log_cx;
        qinfo.options = tls_options;
        qinfo.http_body_min_rate = LWS_HTTP_BODY_MIN_RATE_NONE;
        qinfo.server_any_http_method = 1;
        qinfo.server_raw_uri = 1;
        qinfo.http_body_piece_secs = LWS_HTTP_BODY_PIECE_SECS_NONE;
        qinfo.no_extended_connect = 1;
        qinfo.server_ssl_cert_mem = s->ssl_cert_mem;
        qinfo.server_ssl_cert_mem_len = (unsigned int) strlen(s->ssl_cert_mem);
        qinfo.server_ssl_private_key_mem = s->ssl_key_mem;
        qinfo.server_ssl_private_key_mem_len = (unsigned int) strlen(s->ssl_key_mem);
        qinfo.server_ssl_ca_mem = s->ssl_ca_mem;
        qinfo.server_ssl_ca_mem_len = s->ssl_ca_mem ? (unsigned int) strlen(s->ssl_ca_mem) : 0;
        qinfo.ssl_private_key_password = s->ssl_passphrase;
        qinfo.listen_accept_role = "quic";
        qinfo.listen_accept_protocol = TJS_HTTP_PROTOCOL_NAME;
        qinfo.alpn = "h3,lws-quic";
        /* lws treats vhosts with equal iface and port as sharing a listener,
         * and on destroy hands the listen sockets, here the QUIC UDP socket,
         * to such a sibling. Every QUIC vhost has no iface and the same
         * no-listen port, so closing one of two h3 servers moved its UDP
         * socket onto the other and freed lists the socket was still on. A
         * per-server label keeps each QUIC vhost to itself. */
        snprintf(s->quic_iface, sizeof(s->quic_iface), "tjs-h3-%p", (void *) s);
        qinfo.iface = s->quic_iface;

        s->quic_vhost = lws_create_vhost(lws_ctx, &qinfo);
        if (!s->quic_vhost || !lws_create_adopt_udp(s->quic_vhost,
                                                    udp_ads,
                                                    s->port,
                                                    LWS_CAUDP_BIND,
                                                    TJS_HTTP_PROTOCOL_NAME,
                                                    NULL,
                                                    NULL,
                                                    NULL,
                                                    NULL,
                                                    "tjs-quic-listen")) {
            /*
             * The QUIC listener could not be brought up (eg, the UDP port the
             * TCP listener was auto-assigned is already taken). Tear down the
             * vhosts that were created, mirroring close(): the PROTOCOL_DESTROY
             * of the TCP vhost runs on a later service loop and reads s via the
             * vhost user pointer, so s must be kept alive (via the pin) until
             * then or that callback reads freed memory. The server never
             * started, so drop the close callback rather than firing it.
             */
            JS_FreeValue(ctx, s->close_callback);
            s->close_callback = JS_UNDEFINED;
            s->closed = true;
            s->vhost_count = s->quic_vhost ? 2 : 1;
            tjs__handle_pin(ctx, &s->pin, obj);
            if (s->quic_vhost) {
                lws_vhost_destroy(s->quic_vhost);
                s->quic_vhost = NULL;
            }
            lws_vhost_destroy(s->vhost);
            s->vhost = NULL;
            JS_FreeValue(ctx, obj);
            return JS_ThrowPlainError(ctx, "failed to create HTTP/3 (QUIC) listener on port %d", s->port);
        }

        s->vhost_count = 2;
    }

    /* Prevent GC while server is active. */
    tjs__handle_pin(ctx, &s->pin, obj);

    /* Kick lws service loop. */
    lws_cancel_service(lws_ctx);

    return obj;
}

static bool tjs_http_is_websocket(void *opaque, struct lws *wsi) {
    TJSHttpServer *s = opaque;
    TJSWsConnection *ws = NULL;
    HASH_FIND_PTR(s->websockets, &wsi, ws);
    return ws != NULL;
}

/*
 * HttpServer.prototype.close()
 *
 * Requests are cut off, but the client of a WebSocket gets the messages sent so far and a Close frame.
 */
static JSValue tjs_httpserver_close(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSHttpServer *s = tjs_httpserver_get(ctx, this_val);
    if (!s) {
        return JS_EXCEPTION;
    }

    /* lws closes the listening socket and the connections from timers, one for each,
     * and the watcher of the socket is the only one that keeps the loop running. The
     * socket can go a pass of the loop before the connections: its timer is a little
     * older, and the clock of lws moves in steps of a millisecond or more on Windows. */
    if (!s->closed) {
        s->holds_loop = true;
        tjs__lws_conn_ref(ctx);
    }

    s->closed = true;

    if (s->quic_vhost) {
        lws_vhost_destroy(s->quic_vhost);
        s->quic_vhost = NULL;
    }

    if (s->vhost) {
        TJSWsConnection *ws, *tmp;
        HASH_ITER(hh, s->websockets, ws, tmp) {
            lws_set_timer_usecs(ws->wsi, TJS_WS_SERVER_CLOSE_SECS * LWS_USEC_PER_SEC);
            if (ws->established) {
                tjs_wsconn_start_close(ws, LWS_CLOSE_STATUS_GOINGAWAY, "", 0);
            }
        }

        if (s->websockets) {
            tjs__lws_vhost_destroy_except(tjs__lws_get_context(ctx), s->vhost, tjs_http_is_websocket, s);
        } else {
            lws_vhost_destroy(s->vhost);
        }
        s->vhost = NULL;
    }

    /* Release callback references to break reference cycles.
     * The server struct must stay alive (via the pin) until lws
     * fires PROTOCOL_DESTROY, so we only release callbacks here.
     * Those of the WebSockets go then too: they still close. */
    JS_FreeValue(ctx, s->callback);
    s->callback = JS_UNDEFINED;

    JS_FreeValue(ctx, s->body_chunk_callback);
    s->body_chunk_callback = JS_UNDEFINED;

    JS_FreeValue(ctx, s->request_close_callback);
    s->request_close_callback = JS_UNDEFINED;

    return JS_UNDEFINED;
}

/* Advertise HTTP/3 to h1/h2 (TCP) clients via Alt-Svc so they can discover and
 * upgrade to the QUIC listener on the same port. Not emitted on h3 responses
 * (the client is already on h3). */
static int tjs_http_add_altsvc(TJSHttpServer *s, TJSHttpRequest *req, unsigned char **p, unsigned char *end) {
    if (!s->quic_vhost || req->http_version == TJS_HTTP_3) {
        return 0;
    }

    char altsvc[64];
    int n = lws_snprintf(altsvc, sizeof(altsvc), "h3=\":%d\"; ma=86400", s->port);

    return lws_add_http_header_by_name(req->wsi,
                                       (const unsigned char *) "alt-svc:",
                                       (const unsigned char *) altsvc,
                                       n,
                                       p,
                                       end);
}

typedef struct {
    const char *name;
    const char *value;
    size_t value_len;
} TJSHttpHeader;

/* Room for the parts of a response head that are not in its headers array: the
 * status, content-length, alt-svc and the like. */
#define TJS_HTTP_HEAD_BASE_SIZE 512
/* What a header takes besides its name and its value, in any of the encodings. */
#define TJS_HTTP_HEADER_OVERHEAD 16

/* Add everything that belongs in the head of a response. Returns the name of the
 * first header that could not be added, or NULL if they all could. */
static const char *tjs_http_add_headers(TJSHttpServer *s,
                                        TJSHttpRequest *req,
                                        int status,
                                        const TJSHttpHeader *headers,
                                        size_t n_headers,
                                        bool streaming,
                                        int64_t content_length,
                                        unsigned char **p,
                                        unsigned char *end) {
    struct lws *wsi = req->wsi;
    bool has_content_length = false;

    /* A streaming response ends with its stream over HTTP/2 and HTTP/3, and with
     * the last chunk over HTTP/1.1, so the connection can be used again. HTTP/1.0
     * has no chunks: there it ends with the connection, which
     * lws_add_http_common_headers() sees to. */
    if (streaming && req->http_version != TJS_HTTP_1_1) {
        if (lws_add_http_common_headers(wsi, (unsigned int) status, NULL, LWS_ILLEGAL_HTTP_CONTENT_LEN, p, end)) {
            return "status";
        }
    } else if (lws_add_http_header_status(wsi, (unsigned int) status, p, end)) {
        return "status";
    }

    if (streaming && req->http_version == TJS_HTTP_1_1 &&
        lws_add_http_header_by_token(wsi,
                                     WSI_TOKEN_HTTP_TRANSFER_ENCODING,
                                     (const unsigned char *) "chunked",
                                     7,
                                     p,
                                     end)) {
        return "transfer-encoding";
    }

    if (tjs_http_add_altsvc(s, req, p, end)) {
        return "alt-svc";
    }

    for (size_t i = 0; i < n_headers; i++) {
        const TJSHttpHeader *h = &headers[i];

        if (!strcasecmp(h->name, "content-length")) {
            has_content_length = true;
        }

        if (lws_add_http_header_by_name(wsi,
                                        (const unsigned char *) h->name,
                                        (const unsigned char *) h->value,
                                        (int) h->value_len,
                                        p,
                                        end)) {
            return h->name;
        }
    }

    /* An HTTP/1.0 client takes it that the connection closes unless told
     * otherwise, and may wait for that. A streaming response to one has the
     * header already. */
    const char *connection = req->close_after ? "close" : req->h10_keep_alive ? "keep-alive" : NULL;
    if (connection && !(streaming && req->http_version == TJS_HTTP_1_0) &&
        lws_add_http_header_by_token(wsi,
                                     WSI_TOKEN_CONNECTION,
                                     (const unsigned char *) connection,
                                     (int) strlen(connection),
                                     p,
                                     end)) {
        return "connection";
    }

    if (content_length >= 0 && !has_content_length &&
        lws_add_http_header_content_length(wsi, (lws_filepos_t) content_length, p, end)) {
        return "content-length";
    }

    return NULL;
}

/*
 * Compose the head of a response, of whatever size it is.
 * js_headers: [[name, value], ...]
 * streaming: the body follows in chunks
 * content_length: what to say that its length is, or -1 for nothing
 *
 * Returns a js_malloc()ed buffer, the head after LWS_PRE bytes of padding, or
 * NULL with an exception pending. Nothing was sent then, so the request can be
 * answered with something else.
 */
static uint8_t *tjs_http_compose_head(JSContext *ctx,
                                      TJSHttpServer *s,
                                      TJSHttpRequest *req,
                                      int status,
                                      JSValue js_headers,
                                      bool streaming,
                                      int64_t content_length,
                                      size_t *head_len) {
    int64_t n_headers;
    if (JS_GetLength(ctx, js_headers, &n_headers)) {
        return NULL;
    }

    uint8_t *buf = NULL;
    size_t size = LWS_PRE + TJS_HTTP_HEAD_BASE_SIZE;
    TJSHttpHeader *headers = js_mallocz(ctx, sizeof(*headers) * ((size_t) n_headers + 1));
    if (!headers) {
        return NULL;
    }

    for (int64_t i = 0; i < n_headers; i++) {
        JSValue pair = JS_GetPropertyInt64(ctx, js_headers, i);
        JSValue js_name = JS_GetPropertyUint32(ctx, pair, 0);
        JSValue js_value = JS_GetPropertyUint32(ctx, pair, 1);
        size_t name_len = 0;

        headers[i].name = JS_ToCStringLen(ctx, &name_len, js_name);
        headers[i].value = JS_ToCStringLen(ctx, &headers[i].value_len, js_value);
        JS_FreeValue(ctx, js_name);
        JS_FreeValue(ctx, js_value);
        JS_FreeValue(ctx, pair);
        if (!headers[i].name || !headers[i].value) {
            goto done;
        }

        size += name_len + headers[i].value_len + TJS_HTTP_HEADER_OVERHEAD;
    }

    /* lws counts in int. */
    if (size > INT32_MAX) {
        JS_ThrowRangeError(ctx, "response headers too large");
        goto done;
    }

    buf = js_malloc(ctx, size);
    if (!buf) {
        goto done;
    }

    unsigned char *start = buf + LWS_PRE;
    unsigned char *p = start;
    unsigned char *end = buf + size - 1;
    const char *bad =
        tjs_http_add_headers(s, req, status, headers, (size_t) n_headers, streaming, content_length, &p, end);
    if (!bad && lws_finalize_http_header(req->wsi, &p, end)) {
        bad = "end";
    }

    if (bad) {
        /* There is room for all of them, so lws refused what is in it, eg, a
         * control character. */
        JS_ThrowTypeError(ctx, "invalid response header: %s", bad);
        js_free(ctx, buf);
        buf = NULL;
        goto done;
    }

    *head_len = (size_t) (p - start);

done:
    for (int64_t i = 0; i < n_headers; i++) {
        JS_FreeCString(ctx, headers[i].name);
        JS_FreeCString(ctx, headers[i].value);
    }
    js_free(ctx, headers);
    return buf;
}

/* The response can't be completed. The client must learn that, or it would take
 * what it has got for all of it: over HTTP/1.1 the connection closes without the
 * last chunk, over HTTP/2 and HTTP/3 the stream is reset. */
static void tjs_http_response_failed(JSContext *ctx, TJSHttpRequest *req) {
    TJSHttpPendingWrite *head = NULL;
    if (!list_empty(&req->pending_writes)) {
        TJSHttpPendingWrite *pw = list_entry(req->pending_writes.next, TJSHttpPendingWrite, link);
        if (pw->is_head) {
            head = pw;
            list_del(&head->link);
        }
    }

    req->failed = true;
    tjs_http_free_pending_writes(JS_GetRuntime(ctx), req);

    if (head) {
        /* It is still to go, tjs_http_write_next() does the rest. */
        list_add_tail(&head->link, &req->pending_writes);
    } else {
        lws_http_answer_failed(req->wsi);
    }
}

/* Get the bytes of an ArrayBuffer or a typed array, valid while it is not
 * changed. Returns -1 with an exception pending for anything else. */
static int tjs_http_get_bytes(JSContext *ctx, JSValue val, const uint8_t **data, size_t *len) {
    JSValue ab = val;
    size_t offset = 0;
    size_t ab_len;

    if (JS_IsArrayBuffer(val)) {
        JS_DupValue(ctx, ab);
    } else {
        ab = JS_GetTypedArrayBuffer(ctx, val, &offset, len, NULL);
        if (JS_IsException(ab)) {
            JS_FreeValue(ctx, JS_GetException(ctx));
            JS_ThrowTypeError(ctx, "a response body can only have chunks of bytes, such as a Uint8Array");
            return -1;
        }
    }

    const uint8_t *buf = JS_GetArrayBuffer(ctx, &ab_len, ab);
    JS_FreeValue(ctx, ab);
    if (!buf) {
        /* An empty one may have no memory. */
        *data = NULL;
        *len = 0;
        return JS_HasException(ctx) ? -1 : 0;
    }

    if (JS_IsArrayBuffer(val)) {
        *len = ab_len;
    }
    *data = buf + offset;
    return 0;
}

/* data has LWS_PRE bytes of padding ahead of its len bytes, or is NULL to have it
 * allocated for the caller to fill in. */
static TJSHttpPendingWrite *tjs_http_new_write(JSContext *ctx, uint8_t *data, size_t len) {
    TJSHttpPendingWrite *pw = js_mallocz(ctx, sizeof(*pw));
    if (!pw) {
        return NULL;
    }

    pw->data = data ? data : js_malloc(ctx, LWS_PRE + len);
    if (!pw->data) {
        js_free(ctx, pw);
        return NULL;
    }

    pw->len = len;
    return pw;
}

static void tjs_http_queue_write(TJSHttpRequest *req, TJSHttpPendingWrite *pw) {
    list_add_tail(&pw->link, &req->pending_writes);
    lws_callback_on_writable(req->wsi);
}

/*
 * HttpServer.prototype.sendResponse(requestId, status, headersArray, bodyBuffer, addLength, closeAfter)
 *
 * headersArray: [[name, value], ...]
 * bodyBuffer: ArrayBuffer, TypedArray, or null
 * addLength: boolean, whether to add a content-length if headersArray has none
 * closeAfter: boolean, whether to close the connection after it (HTTP/1.x only)
 */
static JSValue tjs_httpserver_send_response(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSHttpServer *s = tjs_httpserver_get(ctx, this_val);
    if (!s) {
        return JS_EXCEPTION;
    }

    int64_t req_id;
    int status;
    if (JS_ToInt64(ctx, &req_id, argv[0]) || JS_ToInt32(ctx, &status, argv[1])) {
        return JS_EXCEPTION;
    }

    TJSHttpRequest *req = tjs_http_find_request(s, req_id);
    if (!req || req->responded || req->failed) {
        return JS_UNDEFINED; /* Request already handled or gone. */
    }

    const uint8_t *body = NULL;
    size_t body_len = 0;
    if (!JS_IsNull(argv[3]) && tjs_http_get_bytes(ctx, argv[3], &body, &body_len)) {
        return JS_EXCEPTION;
    }

    req->close_after = JS_ToBool(ctx, argv[5]);

    int64_t content_length = JS_ToBool(ctx, argv[4]) ? (int64_t) body_len : -1;
    size_t head_len;
    uint8_t *head = tjs_http_compose_head(ctx, s, req, status, argv[2], false, content_length, &head_len);
    if (!head) {
        return JS_EXCEPTION;
    }

    TJSHttpPendingWrite *head_pw = tjs_http_new_write(ctx, head, head_len);
    /* Without a body too: it is the last write that completes the transaction. */
    TJSHttpPendingWrite *body_pw = head_pw ? tjs_http_new_write(ctx, NULL, body_len) : NULL;
    if (!body_pw) {
        js_free(ctx, head);
        js_free(ctx, head_pw);
        return JS_EXCEPTION;
    }

    head_pw->is_head = true;
    body_pw->is_final = true;
    if (body_len > 0) {
        memcpy(body_pw->data + LWS_PRE, body, body_len);
    }

    req->responded = true;
    req->ended = true;
    tjs_http_queue_write(req, head_pw);
    tjs_http_queue_write(req, body_pw);

    /* No writable callback gets here any more, but what can go now still does. */
    if (s->closed) {
        tjs_http_write_next(ctx, req);
    }

    return JS_UNDEFINED;
}

/*
 * HttpServer.prototype.sendHeaders(requestId, status, headersArray, closeAfter)
 *
 * Send only the HTTP headers for a streaming response (no Content-Length).
 */
static JSValue tjs_httpserver_send_headers(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSHttpServer *s = tjs_httpserver_get(ctx, this_val);
    if (!s) {
        return JS_EXCEPTION;
    }

    int64_t req_id;
    int status;
    if (JS_ToInt64(ctx, &req_id, argv[0]) || JS_ToInt32(ctx, &status, argv[1])) {
        return JS_EXCEPTION;
    }

    /* False tells the caller the request is gone, so it can drop the body. */
    TJSHttpRequest *req = tjs_http_find_request(s, req_id);
    if (!req || req->responded || req->failed || s->closed) {
        return JS_FALSE;
    }

    req->close_after = JS_ToBool(ctx, argv[3]);

    size_t head_len;
    uint8_t *head = tjs_http_compose_head(ctx, s, req, status, argv[2], true, -1, &head_len);
    if (!head) {
        return JS_EXCEPTION;
    }

    TJSHttpPendingWrite *pw = tjs_http_new_write(ctx, head, head_len);
    if (!pw) {
        js_free(ctx, head);
        return JS_EXCEPTION;
    }

    pw->is_head = true;
    req->responded = true;
    req->streaming = true;
    req->chunked_response = req->http_version == TJS_HTTP_1_1;
    tjs_http_queue_write(req, pw);

    return JS_TRUE;
}

/*
 * HttpServer.prototype.sendBody(requestId, data, isFinal)
 *
 * Queue a body chunk for a streaming response.
 * data: Uint8Array/ArrayBuffer or null (for final empty chunk).
 * isFinal: boolean, true if this is the last chunk.
 */
static JSValue tjs_httpserver_send_body(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSHttpServer *s = tjs_httpserver_get(ctx, this_val);
    if (!s) {
        return JS_EXCEPTION;
    }

    int64_t req_id;
    if (JS_ToInt64(ctx, &req_id, argv[0])) {
        return JS_EXCEPTION;
    }

    /* false tells the caller the request is gone (its connection or the server
     * closed), so it can stop producing the body. */
    TJSHttpRequest *req = tjs_http_find_request(s, req_id);
    if (!req || req->failed || s->closed) {
        return JS_FALSE;
    }

    bool is_final = JS_ToBool(ctx, argv[2]);

    const uint8_t *data = NULL;
    size_t data_len = 0;
    if (!JS_IsNull(argv[1]) && tjs_http_get_bytes(ctx, argv[1], &data, &data_len)) {
        return JS_EXCEPTION;
    }

    /* For an h1 chunked streaming response we frame the payload ourselves:
     * a non-empty chunk as "<hex-len>\r\n<data>\r\n", and the final write as the
     * terminating "0\r\n\r\n". (Over h2 the body is raw DATA frames terminated by
     * END_STREAM, so leave the bytes unframed there.) */
    char chunk_hdr[24];
    size_t chunk_hdr_len = 0;
    const char *chunk_end = "";

    if (req->chunked_response) {
        if (data_len > 0) {
            chunk_hdr_len = (size_t) snprintf(chunk_hdr, sizeof(chunk_hdr), "%zx\r\n", data_len);
            chunk_end = is_final ? "\r\n0\r\n\r\n" : "\r\n";
        } else if (is_final) {
            chunk_end = "0\r\n\r\n";
        }
    }

    size_t chunk_end_len = strlen(chunk_end);
    TJSHttpPendingWrite *pw = tjs_http_new_write(ctx, NULL, chunk_hdr_len + data_len + chunk_end_len);
    if (!pw) {
        return JS_EXCEPTION;
    }
    pw->is_final = is_final;

    uint8_t *w = pw->data + LWS_PRE;
    memcpy(w, chunk_hdr, chunk_hdr_len);
    if (data_len > 0) {
        memcpy(w + chunk_hdr_len, data, data_len);
    }
    memcpy(w + chunk_hdr_len + data_len, chunk_end, chunk_end_len);

    req->ended = is_final;
    tjs_http_queue_write(req, pw);

    return JS_TRUE;
}

/*
 * HttpServer.prototype.failResponse(requestId)
 *
 * Give up on a response, started or not. What is still queued of it is dropped.
 * Returns whether there was one, or the request is gone.
 */
static JSValue tjs_httpserver_fail_response(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSHttpServer *s = tjs_httpserver_get(ctx, this_val);
    if (!s) {
        return JS_EXCEPTION;
    }

    int64_t req_id;
    if (JS_ToInt64(ctx, &req_id, argv[0])) {
        return JS_EXCEPTION;
    }

    TJSHttpRequest *req = tjs_http_find_request(s, req_id);
    if (!req || req->failed || s->closed) {
        return JS_FALSE;
    }

    tjs_http_response_failed(ctx, req);
    return JS_TRUE;
}

/*
 * HttpServer.prototype.port (getter)
 */
static JSValue tjs_httpserver_port_get(JSContext *ctx, JSValue this_val) {
    TJSHttpServer *s = tjs_httpserver_get(ctx, this_val);
    if (!s) {
        return JS_EXCEPTION;
    }
    return JS_NewInt32(ctx, s->port);
}

/*
 * WsConnection methods.
 */
static JSValue wsconn_queue_write(TJSWsConnection *ws, const uint8_t *data, size_t len, bool is_text) {
    if (!ws->wsi || ws->closing.started) {
        return JS_UNDEFINED;
    }
    if (tjs__ws_queue_add(ws->ctx, &ws->pending_writes, data, len, is_text)) {
        return JS_EXCEPTION;
    }

    lws_callback_on_writable(ws->wsi);
    return JS_UNDEFINED;
}

static JSValue tjs_wsconn_send_text(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWsConnection *ws = tjs_wsconn_get(ctx, this_val);
    if (!ws) {
        return JS_EXCEPTION;
    }

    size_t len;
    const char *text = JS_ToCStringLen(ctx, &len, argv[0]);
    if (!text) {
        return JS_EXCEPTION;
    }

    JSValue ret = wsconn_queue_write(ws, (const uint8_t *) text, len, true);

    JS_FreeCString(ctx, text);
    return ret;
}

static JSValue tjs_wsconn_send_binary(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWsConnection *ws = tjs_wsconn_get(ctx, this_val);
    if (!ws) {
        return JS_EXCEPTION;
    }

    size_t size;
    size_t off = 0;
    uint8_t *buf;

    /* Try ArrayBuffer first, then TypedArray/DataView. */
    buf = JS_GetArrayBuffer(ctx, &size, argv[0]);
    if (!buf) {
        JS_FreeValue(ctx, JS_GetException(ctx));
        size_t bpe, asize;
        JSValue abuf = JS_GetTypedArrayBuffer(ctx, argv[0], &off, &size, &bpe);
        if (JS_IsException(abuf)) {
            return JS_EXCEPTION;
        }
        buf = JS_GetArrayBuffer(ctx, &asize, abuf);
        JS_FreeValue(ctx, abuf);
        if (!buf) {
            return JS_EXCEPTION;
        }
    }

    return wsconn_queue_write(ws, buf + off, size, false);
}

static JSValue tjs_wsconn_close(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWsConnection *ws = tjs_wsconn_get(ctx, this_val);
    if (!ws) {
        return JS_EXCEPTION;
    }

    int code = 1000;
    if (argc > 0 && !JS_IsUndefined(argv[0]) && JS_ToInt32(ctx, &code, argv[0])) {
        return JS_EXCEPTION;
    }
    if (code == 1005 || code == 1006) {
        /* The close handler gets these for a peer that sent no code or no Close
         * frame, and may pass them on to another connection. */
        code = TJS_WS_CLOSE_NO_CODE;
    } else if (!((code >= 1000 && code <= 1014 && code != 1004) || (code >= 3000 && code <= 4999))) {
        return JS_ThrowRangeError(ctx, "invalid close code: %d", code);
    }

    const char *reason = "";
    size_t rlen = 0;
    if (argc > 1 && !JS_IsUndefined(argv[1])) {
        reason = JS_ToCStringLen(ctx, &rlen, argv[1]);
        if (!reason) {
            return JS_EXCEPTION;
        }
    }

    if (ws->wsi) {
        tjs_wsconn_start_close(ws, code, reason, rlen);
    }

    if (argc > 1 && !JS_IsUndefined(argv[1])) {
        JS_FreeCString(ctx, reason);
    }

    return JS_UNDEFINED;
}

static JSValue tjs_wsconn_data_get(JSContext *ctx, JSValue this_val) {
    TJSWsConnection *ws = tjs_wsconn_get(ctx, this_val);
    if (!ws) {
        return JS_EXCEPTION;
    }
    return JS_DupValue(ctx, ws->data);
}

static JSValue tjs_wsconn_data_set(JSContext *ctx, JSValue this_val, JSValue value) {
    TJSWsConnection *ws = tjs_wsconn_get(ctx, this_val);
    if (!ws) {
        return JS_EXCEPTION;
    }
    JS_FreeValue(ctx, ws->data);
    ws->data = JS_DupValue(ctx, value);
    return JS_UNDEFINED;
}

static JSValue tjs_wsconn_remoteaddr_get(JSContext *ctx, JSValue this_val) {
    TJSWsConnection *ws = tjs_wsconn_get(ctx, this_val);
    if (!ws) {
        return JS_EXCEPTION;
    }
    return JS_NewString(ctx, ws->remote_addr);
}

static JSValue tjs_wsconn_bufferedamount_get(JSContext *ctx, JSValue this_val) {
    TJSWsConnection *ws = tjs_wsconn_get(ctx, this_val);
    if (!ws) {
        return JS_EXCEPTION;
    }
    return JS_NewInt64(ctx, (int64_t) tjs__ws_queue_bytes(&ws->pending_writes));
}

static const JSCFunctionListEntry tjs_wsconn_proto_funcs[] = {
    JS_CGETSET_DEF("data", tjs_wsconn_data_get, tjs_wsconn_data_set),
    JS_CGETSET_DEF("remoteAddress", tjs_wsconn_remoteaddr_get, NULL),
    JS_CGETSET_DEF("bufferedAmount", tjs_wsconn_bufferedamount_get, NULL),
    TJS_CFUNC_DEF("sendText", 1, tjs_wsconn_send_text),
    TJS_CFUNC_DEF("sendBinary", 1, tjs_wsconn_send_binary),
    TJS_CFUNC_DEF("close", 2, tjs_wsconn_close),
};

static const JSCFunctionListEntry tjs_httpserver_proto_funcs[] = {
    JS_CGETSET_DEF("port", tjs_httpserver_port_get, NULL),
    TJS_CFUNC_DEF("close", 0, tjs_httpserver_close),
    TJS_CFUNC_DEF("sendResponse", 6, tjs_httpserver_send_response),
    TJS_CFUNC_DEF("sendHeaders", 4, tjs_httpserver_send_headers),
    TJS_CFUNC_DEF("sendBody", 3, tjs_httpserver_send_body),
    TJS_CFUNC_DEF("failResponse", 1, tjs_httpserver_fail_response),
    TJS_CFUNC_DEF("acceptUpgrade", 4, tjs_httpserver_accept_upgrade),
};

void tjs__mod_httpserver_init(JSContext *ctx, JSValue ns) {
    JSValue proto, obj;

    /* WsConnection class */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_WSCONN, &tjs_wsconn_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_wsconn_proto_funcs, countof(tjs_wsconn_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_WSCONN), proto);

    /* HttpServer class */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_HTTPSERVER, &tjs_httpserver_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_httpserver_proto_funcs, countof(tjs_httpserver_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_HTTPSERVER), proto);

    /* HttpServer constructor */
    obj = JS_NewCFunction2(ctx, tjs_httpserver_constructor, "HttpServer", 1, JS_CFUNC_constructor, 0);
    JS_DefinePropertyValueStr(ctx, ns, "HttpServer", obj, JS_PROP_C_W_E);
}
