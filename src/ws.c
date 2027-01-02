/*
 * txiki.js
 *
 * Copyright (c) 2022-present Saúl Ibarra Corretgé <s@saghul.net>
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

#include "list.h"
#include "mem.h"
#include "private.h"
#include "ws-utils.h"

#include <string.h>

enum {
    WS_CALLBACK_CLOSE = 0,
    WS_CALLBACK_CLOSING,
    WS_CALLBACK_ERROR,
    WS_CALLBACK_MESSAGE,
    WS_CALLBACK_OPEN,
    WS_CALLBACK_MAX
};

#define TJS_LWS_PROTOCOL_NAME "tjs-ws"

typedef struct {
    TJSHandlePin pin;
    JSContext *ctx;
    JSValue callbacks[WS_CALLBACK_MAX];
    struct lws *wsi;
    bool established;
    TJSWsClose closing;
    TBuf recv_buf;
    bool recv_is_binary;
    struct list_head pending_writes;
    bool offers_protocols;
    char *protocol;
    /* Why we refused the server's answer, if we did. */
    const char *refusal;
    /* Custom request headers (parallel arrays). */
    JSValue header_names;
    JSValue header_values;
    size_t headers_len; /* at most what they take in the handshake */
} TJSWs;

static void tjs_ws_finalizer(JSRuntime *rt, JSValue val) {
    TJSWs *w = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WS));
    if (w) {
        /* A pinned socket holds a ref to itself, so it can't be finalized until
         * the pin is released (in the lws close/error callback). */
        CHECK(JS_IsUndefined(w->pin.obj));
        for (int i = 0; i < WS_CALLBACK_MAX; i++) {
            JS_FreeValueRT(rt, w->callbacks[i]);
        }
        tjs__ws_queue_free(rt, &w->pending_writes);
        tbuf_free(&w->recv_buf);
        tjs__free(w->protocol);
        JS_FreeValueRT(rt, w->header_names);
        JS_FreeValueRT(rt, w->header_values);
        js_free_rt(rt, w);
    }
}

static void tjs_ws_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSWs *w = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WS));
    if (w) {
        for (int i = 0; i < WS_CALLBACK_MAX; i++) {
            JS_MarkValue(rt, w->callbacks[i], mark_func);
        }
        JS_MarkValue(rt, w->header_names, mark_func);
        JS_MarkValue(rt, w->header_values, mark_func);
    }
}

static JSClassDef tjs_ws_class = {
    "WebSocket",
    .finalizer = tjs_ws_finalizer,
    .gc_mark = tjs_ws_mark,
};

static TJSWs *tjs_ws_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_WS));
}

/* Clear the JS callbacks at teardown (see TJSHandlePin.detach) so the lws
 * close/error callback dispatches nothing once the context is destroyed. */
static void tjs_ws_detach(TJSHandlePin *pin) {
    TJSWs *w = list_entry(pin, TJSWs, pin);
    for (int i = 0; i < WS_CALLBACK_MAX; i++) {
        JS_FreeValue(w->ctx, w->callbacks[i]);
        w->callbacks[i] = JS_UNDEFINED;
    }
}

static void maybe_call_callback(TJSWs *w, int event, int argc, JSValue *argv) {
    JSContext *ctx = w->ctx;

    JSValue cb = w->callbacks[event];
    if (!JS_IsFunction(ctx, cb)) {
        for (int i = 0; i < argc; i++) {
            JS_FreeValue(ctx, argv[i]);
        }
        return;
    }

    tjs_call_handler(ctx, cb, argc, argv);

    for (int i = 0; i < argc; i++) {
        JS_FreeValue(ctx, argv[i]);
    }
}

/* The value of a header, or NULL if there is none or it is empty. If it came more
 * than once, the values are joined with commas. */
static char *copy_header(struct lws *wsi, enum lws_token_indexes header) {
    int len = lws_hdr_total_length(wsi, header);
    if (len == 0) {
        return NULL;
    }

    char *value = tjs__malloc(len + 1);
    CHECK_NOT_NULL(value);
    CHECK_EQ(lws_hdr_copy(wsi, value, len + 1, header), len);

    return value;
}

/* What a server that refused the handshake with a 401 asks for, or undefined. */
static JSValue get_challenge(JSContext *ctx, struct lws *wsi) {
    if (lws_http_client_http_response(wsi) != 401) {
        return JS_UNDEFINED;
    }

    char *value = copy_header(wsi, WSI_TOKEN_HTTP_WWW_AUTHENTICATE);
    JSValue challenge = value ? JS_NewString(ctx, value) : JS_UNDEFINED;
    tjs__free(value);

    return challenge;
}

/* The connection is gone. Without the peer's Close frame that is an error. */
static void report_close(TJSWs *w, const char *error, JSValue challenge) {
    if (!w->closing.received) {
        JSValue args[2] = { JS_NewString(w->ctx, error), challenge };
        maybe_call_callback(w, WS_CALLBACK_ERROR, 2, args);
    }

    JSValue args[3];
    tjs__ws_close_result(w->ctx, &w->closing, args);
    maybe_call_callback(w, WS_CALLBACK_CLOSE, 3, args);
}

static bool is_utf8(const uint8_t *text, size_t len) {
    unsigned char state = 0;
    return !lws_check_utf8(&state, text, len) && state == 0;
}

/* The payload of a Close frame: a code, then the reason. */
static bool has_utf8_reason(const uint8_t *payload, size_t len) {
    return len <= 2 || is_utf8(payload + 2, len - 2);
}

/* For a callback to return, as the peer sent a text that is not UTF-8. */
static int fail_over_utf8(struct lws *wsi) {
    unsigned char reason[] = "bad utf8";
    lws_ws_fail(wsi, LWS_CLOSE_STATUS_INVALID_PAYLOAD, reason, sizeof(reason) - 1);
    return -1;
}

static int tjs_lws_callback(struct lws *wsi, enum lws_callback_reasons reason, void *user, void *in, size_t len) {
    TJSWs *w = (TJSWs *) user;

    /* Some callbacks (e.g. WSI_CREATE) fire before our user pointer is set. */
    if (!w) {
        return 0;
    }

    switch (reason) {
        case LWS_CALLBACK_CLIENT_HANDSHAKE_HEADER_LEN:
            return (int) w->headers_len;

        case LWS_CALLBACK_CLIENT_APPEND_HANDSHAKE_HEADER: {
            if (!JS_IsArray(w->header_names)) {
                break;
            }

            unsigned char **p = (unsigned char **) in, *end = (*p) + len;
            JSContext *ctx = w->ctx;
            int64_t n_headers;
            JS_GetLength(ctx, w->header_names, &n_headers);

            for (int64_t i = 0; i < n_headers; i++) {
                JSValue js_name = JS_GetPropertyUint32(ctx, w->header_names, i);
                JSValue js_value = JS_GetPropertyUint32(ctx, w->header_values, i);

                const char *name = JS_ToCString(ctx, js_name);
                const char *value = JS_ToCString(ctx, js_value);
                JS_FreeValue(ctx, js_name);
                JS_FreeValue(ctx, js_value);

                if (!name || !value) {
                    JS_FreeCString(ctx, name);
                    JS_FreeCString(ctx, value);
                    return -1;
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
            break;
        }

        case LWS_CALLBACK_CLIENT_FILTER_PRE_ESTABLISH: {
            if (w->closing.started) {
                return -1;
            }
            /* Capture negotiated protocol while headers are still available.
             * lws releases the header table before CLIENT_ESTABLISHED fires. */
            w->protocol = copy_header(wsi, WSI_TOKEN_PROTOCOL);
            /* We offer no extensions. lws is built without them, so it does not check this. */
            if (lws_hdr_total_length(wsi, WSI_TOKEN_EXTENSIONS) > 0) {
                w->refusal = "HS: EXT: unknown ext";
                return -1;
            }
            /* lws refuses a subprotocol that we did not offer, but takes an answer without
             * one, and one that names several. No name has a comma in it. */
            if (w->offers_protocols && !w->protocol) {
                w->refusal = "HS: PROTOCOL missing";
                return -1;
            }
            if (w->protocol && strchr(w->protocol, ',')) {
                w->refusal = "HS: PROTOCOL malformed";
                return -1;
            }
            break;
        }

        case LWS_CALLBACK_CLIENT_ESTABLISHED: {
            if (w->closing.started) {
                return -1;
            }
            w->established = true;
            JSValue v = JS_NewString(w->ctx, w->protocol ? w->protocol : "");
            maybe_call_callback(w, WS_CALLBACK_OPEN, 1, &v);
            break;
        }

        case LWS_CALLBACK_CLIENT_RECEIVE: {
            /* JS ignores what comes after close(). If it is not UTF-8, that must not
             * keep the messages from before close() from being sent. */
            if (w->closing.started) {
                break;
            }

            bool is_binary = (bool) lws_frame_is_binary(wsi);
            bool is_first = (bool) lws_is_first_fragment(wsi);
            bool is_final = (bool) lws_is_final_fragment(wsi);

            if (is_first) {
                /* Start of a new message. */
                w->recv_buf.size = 0;
                w->recv_is_binary = is_binary;
            }

            tbuf_put(&w->recv_buf, in, len);

            if (is_final && lws_remaining_packet_payload(wsi) == 0) {
                /* Complete message received. */
                JSValue v;
                if (w->recv_is_binary) {
                    v = JS_NewArrayBufferCopy(w->ctx, w->recv_buf.buf, w->recv_buf.size);
                } else if (is_utf8(w->recv_buf.buf, w->recv_buf.size)) {
                    v = JS_NewStringLen(w->ctx, (const char *) w->recv_buf.buf, w->recv_buf.size);
                } else {
                    return fail_over_utf8(wsi);
                }
                maybe_call_callback(w, WS_CALLBACK_MESSAGE, 1, &v);
                w->recv_buf.size = 0;
            }
            break;
        }

        case LWS_CALLBACK_CLIENT_WRITEABLE: {
            if (!list_empty(&w->pending_writes)) {
                if (tjs__ws_queue_send(w->ctx, &w->pending_writes, wsi)) {
                    return -1;
                }
                if (!list_empty(&w->pending_writes) || w->closing.started) {
                    lws_callback_on_writable(wsi);
                }
            } else if (w->closing.started) {
                return tjs__ws_close_send(&w->closing, wsi, LWS_WS_CLOSE_WAIT_TX | LWS_WS_CLOSE_WAIT_RX);
            }
            break;
        }

        case LWS_CALLBACK_WS_PEER_INITIATED_CLOSE: {
            if (!has_utf8_reason(in, len)) {
                return fail_over_utf8(wsi);
            }
            tjs__ws_close_receive(&w->closing, in, len);
            /* JS calls close() once we have all of its messages, which may take a while
             * for a Blob. */
            lws_ws_hold_close_answer(wsi, 1);
            maybe_call_callback(w, WS_CALLBACK_CLOSING, 0, NULL);
            /* Return 0 to let lws answer it and then close the connection. */
            return 0;
        }

        case LWS_CALLBACK_WS_PEER_CLOSE_ACK: {
            if (!has_utf8_reason(in, len)) {
                return fail_over_utf8(wsi);
            }
            /* lws also starts a close by itself, when the peer does not answer a PING
             * or when close() came before the connection was established. That it
             * is answered does not make those clean. */
            if (w->closing.sent) {
                tjs__ws_close_receive(&w->closing, in, len);
            }
            break;
        }

        case LWS_CALLBACK_CLIENT_CLOSED: {
            w->wsi = NULL;
            w->established = false;

            JSContext *ctx = w->ctx;

            char cause[128];
            lws_wsi_close_cause(wsi, cause, sizeof(cause));
            report_close(w, cause, JS_UNDEFINED);

            tjs__lws_conn_unref(ctx);

            /* Release the prevent-GC ref now that the connection is closed. */
            lws_set_wsi_user(wsi, NULL);
            tjs__handle_unpin(ctx, &w->pin);
            break;
        }

        case LWS_CALLBACK_CLIENT_CONNECTION_ERROR: {
            w->wsi = NULL;
            w->established = false;

            JSContext *ctx = w->ctx;

            const char *error = w->refusal ? w->refusal : in ? (const char *) in : "";
            report_close(w, error, get_challenge(ctx, wsi));

            tjs__lws_conn_unref(ctx);

            /* Release the prevent-GC ref. */
            lws_set_wsi_user(wsi, NULL);
            tjs__handle_unpin(ctx, &w->pin);
            break;
        }

        default:
            break;
    }

    return 0;
}

const struct lws_protocols tjs_ws_protocol = {
    .name = TJS_LWS_PROTOCOL_NAME,
    .callback = tjs_lws_callback,
    .per_session_data_size = 0,
    .rx_buffer_size = 0,
};


static JSValue emit_abnormal_close(JSContext *ctx, int argc, JSValue *argv) {
    CHECK_EQ(argc, 2);

    TJSWs *w = JS_GetOpaque(argv[0], tjs__class_id(ctx, TJS_CLASS_WS));
    if (w) {
        const char *error = JS_ToCString(ctx, argv[1]);
        report_close(w, error ? error : "", JS_UNDEFINED);
        JS_FreeCString(ctx, error);
    }
    return JS_UNDEFINED;
}

/* At most what the strings of a list, header names or values, take in the handshake. */
static size_t headers_length(JSContext *ctx, JSValue list) {
    int64_t n;
    size_t total = 0;

    JS_GetLength(ctx, list, &n);
    for (int64_t i = 0; i < n; i++) {
        JSValue item = JS_GetPropertyUint32(ctx, list, i);
        size_t len = 0;
        const char *str = JS_ToCStringLen(ctx, &len, item);
        total += len + TJS_LWS_HEADER_OVERHEAD;
        JS_FreeCString(ctx, str);
        JS_FreeValue(ctx, item);
    }

    return total;
}

static JSValue tjs_ws_constructor(JSContext *ctx, JSValue new_target, int argc, JSValue *argv) {
    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_WS));
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSWs *w = js_mallocz(ctx, sizeof(*w));
    if (!w) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    w->ctx = ctx;
    for (int i = 0; i < WS_CALLBACK_MAX; i++) {
        w->callbacks[i] = JS_UNDEFINED;
    }
    w->pin.obj = JS_UNDEFINED;
    w->pin.detach = tjs_ws_detach;
    tbuf_init(ctx, &w->recv_buf);
    w->header_names = JS_UNDEFINED;
    w->header_values = JS_UNDEFINED;
    init_list_head(&w->pending_writes);

    const char *url = JS_ToCString(ctx, argv[0]);
    if (!url) {
        js_free(ctx, w);
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    const char *protocols = NULL;
    if (!JS_IsNull(argv[1])) {
        protocols = JS_ToCString(ctx, argv[1]);
        w->offers_protocols = true;
    }

    /* Optional third and fourth arguments: header names and values arrays. */
    if (argc > 3 && JS_IsArray(argv[2])) {
        w->header_names = JS_DupValue(ctx, argv[2]);
        w->header_values = JS_DupValue(ctx, argv[3]);
        w->headers_len = headers_length(ctx, argv[2]) + headers_length(ctx, argv[3]);
    }

    /* Parse the URL. */
    lws_parse_uri_t *uri = tjs__lws_parse_url(url);
    if (!uri) {
        JS_FreeCString(ctx, url);
        JS_FreeCString(ctx, protocols);
        js_free(ctx, w);
        JS_FreeValue(ctx, obj);
        return JS_ThrowTypeError(ctx, "invalid WebSocket URL");
    }

    bool use_ssl = !strcmp(uri->scheme, "wss") || !strcmp(uri->scheme, "https");

    char *full_path = tjs__lws_request_path(url);
    JS_FreeCString(ctx, url);

    struct lws_context *lws_ctx = tjs__lws_get_context(ctx);
    if (!lws_ctx) {
        JS_FreeCString(ctx, protocols);
        lws_parse_uri_destroy(&uri);
        tjs__free(full_path);
        js_free(ctx, w);
        JS_FreeValue(ctx, obj);
        return JS_ThrowPlainError(ctx, "failed to create lws context");
    }

    /* lws emits cci.host verbatim as the Host header; include a non-default
     * port so the server sees the correct authority (RFC 7230 §5.4). */
    char host_hdr[512];
    tjs__lws_format_host(host_hdr, sizeof(host_hdr), uri->scheme, uri->host, uri->port);

    char fail_reason[128];
    struct lws_client_connect_info cci;
    memset(&cci, 0, sizeof(cci));

    cci.context = lws_ctx;
    cci.address = uri->host;
    cci.port = uri->port;
    cci.path = full_path;
    cci.host = host_hdr;
    /* cci.origin stays unset, like for fetch: lws would send it as an Origin
     * header, which is for a browser to send. Node sends none either. */
    /* A redirect fails the handshake, as the standard has it: lws would follow it
     * with the caller's headers, to whatever origin it names. */
    cci.ssl_connection = (use_ssl ? LCCSCF_USE_SSL : 0) | LCCSCF_HTTP_NO_FOLLOW_REDIRECT;
    cci.protocol = protocols;
    /* Classic h1 Upgrade, never ws-over-h2 (RFC 8441): pin the ALPN rather
     * than depend on lws's ws default, which differs between lws versions. */
    cci.alpn = "http/1.1";
    cci.local_protocol_name = TJS_LWS_PROTOCOL_NAME;
    cci.userdata = w;
    cci.pwsi = &w->wsi;
    cci.fail_reason = fail_reason;
    cci.fail_reason_len = sizeof(fail_reason);
    cci.vhost = tjs__lws_select_vhost(ctx, uri->scheme, uri->host, uri->port);

    struct lws *wsi = lws_client_connect_via_info(&cci);

    JS_FreeCString(ctx, protocols);
    lws_parse_uri_destroy(&uri);
    tjs__free(full_path);

    JS_SetOpaque(obj, w);

    /* lws_client_connect_via_info can return NULL if no route to IP address is found,
     * or even assert if no DNS server is found.
     * In the future lws should be patched, but for now we work around the bug */
    if (!wsi) {
        /* Connection failed immediately — fire error and close events asynchronously. */
        JSValue args[2] = { obj, JS_NewString(ctx, fail_reason) };
        CHECK_EQ(JS_EnqueueJob(ctx, emit_abnormal_close, 2, args), 0);
        JS_FreeValue(ctx, args[1]);
        return obj;
    }

    /* Prevent GC while connected. */
    tjs__handle_pin(ctx, &w->pin, obj);

    tjs__lws_conn_ref(ctx);

    /* Kick the lws service loop. With a persistent context, the internal
     * idle/sultimer handles may have stopped. On Windows, lws uses SUL
     * callbacks for async connect checking, so the service loop must be
     * running. lws_cancel_service writes to the event_pipe, which triggers
     * lws_io_cb, restarting the idle and processing pending SUL entries. */
    lws_cancel_service(lws_ctx);

    return obj;
}

static JSValue tjs_ws_callback_get(JSContext *ctx, JSValue this_val, int magic) {
    TJSWs *w = tjs_ws_get(ctx, this_val);
    if (!w) {
        return JS_EXCEPTION;
    }
    return JS_DupValue(ctx, w->callbacks[magic]);
}

static JSValue tjs_ws_callback_set(JSContext *ctx, JSValue this_val, JSValue value, int magic) {
    TJSWs *w = tjs_ws_get(ctx, this_val);
    if (!w) {
        return JS_EXCEPTION;
    }
    if (JS_IsFunction(ctx, value) || JS_IsUndefined(value) || JS_IsNull(value)) {
        JS_FreeValue(ctx, w->callbacks[magic]);
        w->callbacks[magic] = JS_DupValue(ctx, value);
    }
    return JS_UNDEFINED;
}

static JSValue ws_queue_write(TJSWs *w, const uint8_t *data, size_t len, bool is_text) {
    if (tjs__ws_queue_add(w->ctx, &w->pending_writes, data, len, is_text)) {
        return JS_EXCEPTION;
    }

    if (w->wsi) {
        lws_callback_on_writable(w->wsi);
    }
    return JS_UNDEFINED;
}

static JSValue tjs_ws_close(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWs *w = tjs_ws_get(ctx, this_val);
    if (!w) {
        return JS_EXCEPTION;
    }

    int code;
    JS_ToInt32(ctx, &code, argv[0]);
    size_t len;
    const char *reason = JS_ToCStringLen(ctx, &len, argv[1]);
    if (!reason) {
        return JS_EXCEPTION;
    }

    if (w->closing.started) {
        JS_FreeCString(ctx, reason);
        return JS_UNDEFINED;
    }
    tjs__ws_close_start(&w->closing, code, reason, len);

    if (w->wsi) {
        if (w->established) {
            /* Like in Node, no time limit on the messages that go first. Once the
             * Close frame is out, lws waits for the answer until the peer has neither
             * taken nor sent anything for 15 seconds. */
            lws_callback_on_writable(w->wsi);
        } else {
            lws_set_timeout(w->wsi, PENDING_TIMEOUT_USER_OK, LWS_TO_KILL_ASYNC);
        }
    }

    JS_FreeCString(ctx, reason);

    return JS_UNDEFINED;
}

static JSValue tjs_ws_sendBinary(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWs *w = tjs_ws_get(ctx, this_val);
    if (!w) {
        return JS_EXCEPTION;
    }

    size_t size;
    uint8_t *buf = JS_GetArrayBuffer(ctx, &size, argv[0]);
    if (!buf) {
        return JS_EXCEPTION;
    }

    uint64_t off = 0;
    if (argc > 1 && !JS_IsUndefined(argv[1])) {
        if (JS_ToIndex(ctx, &off, argv[1])) {
            return JS_EXCEPTION;
        }
    }

    uint64_t blen = size - off;
    if (argc > 2 && !JS_IsUndefined(argv[2])) {
        if (JS_ToIndex(ctx, &blen, argv[2])) {
            return JS_EXCEPTION;
        }
    }

    return ws_queue_write(w, buf + off, blen, false);
}

static JSValue tjs_ws_sendText(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWs *w = tjs_ws_get(ctx, this_val);
    if (!w) {
        return JS_EXCEPTION;
    }

    size_t len;
    const char *text = JS_ToCStringLen(ctx, &len, argv[0]);
    if (!text) {
        return JS_EXCEPTION;
    }

    JSValue ret = ws_queue_write(w, (const uint8_t *) text, len, true);

    JS_FreeCString(ctx, text);

    return ret;
}

static JSValue tjs_ws_bufferedamount_get(JSContext *ctx, JSValue this_val) {
    TJSWs *w = tjs_ws_get(ctx, this_val);
    if (!w) {
        return JS_EXCEPTION;
    }
    return JS_NewInt64(ctx, (int64_t) tjs__ws_queue_bytes(&w->pending_writes));
}

static JSValue tjs_ws_extensions_get(JSContext *ctx, JSValue this_val) {
    /* A server that chooses one is refused, as we offer none. */
    return JS_NewString(ctx, "");
}

static const JSCFunctionListEntry tjs_ws_proto_funcs[] = {
    JS_CGETSET_DEF("bufferedAmount", tjs_ws_bufferedamount_get, NULL),
    JS_CGETSET_DEF("extensions", tjs_ws_extensions_get, NULL),
    JS_CGETSET_MAGIC_DEF("onclose", tjs_ws_callback_get, tjs_ws_callback_set, WS_CALLBACK_CLOSE),
    JS_CGETSET_MAGIC_DEF("onclosing", tjs_ws_callback_get, tjs_ws_callback_set, WS_CALLBACK_CLOSING),
    JS_CGETSET_MAGIC_DEF("onerror", tjs_ws_callback_get, tjs_ws_callback_set, WS_CALLBACK_ERROR),
    JS_CGETSET_MAGIC_DEF("onmessage", tjs_ws_callback_get, tjs_ws_callback_set, WS_CALLBACK_MESSAGE),
    JS_CGETSET_MAGIC_DEF("onopen", tjs_ws_callback_get, tjs_ws_callback_set, WS_CALLBACK_OPEN),
    TJS_CFUNC_DEF("close", 2, tjs_ws_close),
    TJS_CFUNC_DEF("sendBinary", 1, tjs_ws_sendBinary),
    TJS_CFUNC_DEF("sendText", 1, tjs_ws_sendText),
};

void tjs__mod_ws_init(JSContext *ctx, JSValue ns) {
    JSValue proto, obj;

    /* WebSocket class */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_WS, &tjs_ws_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_ws_proto_funcs, countof(tjs_ws_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_WS), proto);

    /* WebSocket constructor */
    obj = JS_NewCFunction2(ctx, tjs_ws_constructor, "WebSocket", 4, JS_CFUNC_constructor, 0);
    JS_DefinePropertyValueStr(ctx, ns, "WebSocket", obj, JS_PROP_C_W_E);
}
