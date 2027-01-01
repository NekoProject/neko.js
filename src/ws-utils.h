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

#ifndef TJS_WS_UTILS_H
#define TJS_WS_UTILS_H

/* What the two ends of a WebSocket, ws.c and httpserver.c, have in common. */

#include "list.h"
#include "private.h"

/* Appends a message to the queue. Returns nonzero with an exception pending when
 * out of memory. */
int tjs__ws_queue_add(JSContext *ctx, struct list_head *queue, const uint8_t *data, size_t len, bool is_text);
/* Gives lws the first message, which has to be there, or the next frame of it if it
 * is a large one, to send. To be called when the connection is writable. Returns
 * nonzero if the connection failed. */
int tjs__ws_queue_send(JSContext *ctx, struct list_head *queue, struct lws *wsi);
/* The payload bytes that lws does not have yet. */
uint64_t tjs__ws_queue_bytes(struct list_head *queue);
void tjs__ws_queue_free(JSRuntime *rt, struct list_head *queue);

/* RFC 6455, 7.1.5: what to report for a Close frame without a code, and for a
 * connection that ended without one. Not codes to send. */
#define TJS_WS_CLOSE_NO_CODE  1005
#define TJS_WS_CLOSE_NO_FRAME 1006

#define TJS_WS_CLOSE_REASON_MAX 123

/* The closing handshake. Our Close frame goes after all messages in the queue, also
 * when it is the answer to the peer's: for that, hold the answer with
 * lws_ws_hold_close_answer() when the peer's frame comes. */
typedef struct {
    bool started;  /* the queue gets no more messages */
    bool sent;     /* lws has our Close frame */
    bool received; /* the peer's Close frame came, whoever was first */
    /* Of the peer's frame once that came, of ours until then. */
    uint16_t code;
    uint8_t reason_len;
    char reason[TJS_WS_CLOSE_REASON_MAX];
} TJSWsClose;

/* Keeps what the Close frame is to say. A reason that is too long is cut. */
void tjs__ws_close_start(TJSWsClose *close, int code, const char *reason, size_t len);
/* Has lws send the frame and wait for the peer's answer, or answer the peer's frame if
 * that came first. To be called when the connection is writable and the queue is empty,
 * the callback then has to return the result to lws. The peer has 15 seconds to answer,
 * which start again as lws_ws_close_wait() has it for wait. */
int tjs__ws_close_send(TJSWsClose *close, struct lws *wsi, int wait);
/* Keeps what the peer's Close frame says. */
void tjs__ws_close_receive(TJSWsClose *close, const uint8_t *payload, size_t len);
/* What to report once the connection is gone: the code, the reason, and whether the
 * closing handshake was completed. */
void tjs__ws_close_result(JSContext *ctx, const TJSWsClose *close, JSValue result[3]);

#endif
