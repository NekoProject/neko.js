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

#include "ws-utils.h"

#include <string.h>

/* lws closes the connection when it has to keep more than LWS_BUFLIST_OOM_LIMIT of
 * what the socket doesn't take yet, so a longer message goes in several frames.
 * Shorter ones stay whole, as in Node: not every peer can put them together. */
#define TJS_WS_FRAME_MAX (LWS_BUFLIST_OOM_LIMIT / 2)

typedef struct {
    struct list_head link;
    size_t len;
    size_t sent; /* what lws has of it */
    bool is_text;
    uint8_t data[]; /* LWS_PRE bytes for lws to put the frame header in, then the payload */
} TJSWsMessage;

/* QuickJS encodes a lone surrogate as if it were a character, in 3 bytes. That is
 * not UTF-8, and a peer has to fail the connection over it. As in a USVString, put
 * U+FFFD there, which takes 3 bytes as well. */
static void replace_lone_surrogates(uint8_t *text, size_t len) {
    for (size_t i = 0; i + 2 < len; i++) {
        if (text[i] == 0xed && text[i + 1] >= 0xa0) {
            memcpy(text + i, "\xef\xbf\xbd", 3);
            i += 2;
        }
    }
}

int tjs__ws_queue_add(JSContext *ctx, struct list_head *queue, const uint8_t *data, size_t len, bool is_text) {
    TJSWsMessage *msg = js_malloc(ctx, sizeof(*msg) + LWS_PRE + len);
    if (!msg) {
        return -1;
    }

    memcpy(msg->data + LWS_PRE, data, len);
    msg->len = len;
    msg->sent = 0;
    msg->is_text = is_text;
    if (is_text) {
        replace_lone_surrogates(msg->data + LWS_PRE, len);
    }
    list_add_tail(&msg->link, queue);
    return 0;
}

int tjs__ws_queue_send(JSContext *ctx, struct list_head *queue, struct lws *wsi) {
    TJSWsMessage *msg = list_entry(queue->next, TJSWsMessage, link);
    size_t left = msg->len - msg->sent;
    size_t len = left < TJS_WS_FRAME_MAX ? left : TJS_WS_FRAME_MAX;

    int wp = msg->is_text ? LWS_WRITE_TEXT : LWS_WRITE_BINARY;
    if (msg->sent > 0) {
        wp = LWS_WRITE_CONTINUATION;
    }
    if (len < left) {
        wp |= LWS_WRITE_NO_FIN;
    }

    /* The frame header goes over the end of the frame before, which lws is done with. */
    int n = lws_write(wsi, msg->data + LWS_PRE + msg->sent, len, (enum lws_write_protocol) wp);

    msg->sent += len;
    if (n < 0 || msg->sent == msg->len) {
        list_del(&msg->link);
        js_free(ctx, msg);
    }
    return n < 0 ? -1 : 0;
}

uint64_t tjs__ws_queue_bytes(struct list_head *queue) {
    uint64_t bytes = 0;
    struct list_head *el;
    list_for_each(el, queue) {
        TJSWsMessage *msg = list_entry(el, TJSWsMessage, link);
        bytes += msg->len - msg->sent;
    }
    return bytes;
}

void tjs__ws_close_start(TJSWsClose *close, int code, const char *reason, size_t len) {
    close->started = true;
    if (close->received) {
        /* Too late: lws answers with what the peer said, and that is to be reported. */
        return;
    }

    if (len > sizeof(close->reason)) {
        len = sizeof(close->reason);
        /* not in the middle of a character */
        while ((reason[len] & 0xc0) == 0x80) {
            len--;
        }
    }

    close->code = (uint16_t) code;
    close->reason_len = (uint8_t) len;
    memcpy(close->reason, reason, len);
    replace_lone_surrogates((uint8_t *) close->reason, len);
}

int tjs__ws_close_send(TJSWsClose *close, struct lws *wsi, int wait) {
    /* lws may say that it is writable again while it waits for the answer. To ask
     * for the close once more would end the wait. */
    if (close->sent) {
        return 0;
    }

    if (close->received) {
        lws_ws_hold_close_answer(wsi, 0);
        return 0;
    }

    close->sent = true;
    lws_ws_close_wait(wsi, wait);
    lws_close_reason(wsi, (enum lws_close_status) close->code, (unsigned char *) close->reason, close->reason_len);
    return -1;
}

void tjs__ws_close_receive(TJSWsClose *close, const uint8_t *payload, size_t len) {
    close->received = true;
    close->code = TJS_WS_CLOSE_NO_CODE;
    close->reason_len = 0;

    if (len >= 2) {
        /* A control frame has at most 125 bytes. */
        CHECK(len - 2 <= sizeof(close->reason));
        close->code = (uint16_t) (payload[0] << 8 | payload[1]);
        close->reason_len = (uint8_t) (len - 2);
        memcpy(close->reason, payload + 2, len - 2);
    }
}

void tjs__ws_close_result(JSContext *ctx, const TJSWsClose *close, JSValue result[3]) {
    result[0] = JS_NewInt32(ctx, close->received ? close->code : TJS_WS_CLOSE_NO_FRAME);
    result[1] = JS_NewStringLen(ctx, close->reason, close->received ? close->reason_len : 0);
    result[2] = JS_NewBool(ctx, close->received);
}

void tjs__ws_queue_free(JSRuntime *rt, struct list_head *queue) {
    struct list_head *el, *el1;
    list_for_each_safe(el, el1, queue) {
        TJSWsMessage *msg = list_entry(el, TJSWsMessage, link);
        list_del(&msg->link);
        js_free_rt(rt, msg);
    }
}
