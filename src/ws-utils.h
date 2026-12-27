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
/* Gives lws the first message, which has to be there, to send. To be called when
 * the connection is writable. Returns nonzero if the connection failed. */
int tjs__ws_queue_send(JSContext *ctx, struct list_head *queue, struct lws *wsi);
/* The payload bytes in the queue. */
uint64_t tjs__ws_queue_bytes(struct list_head *queue);
void tjs__ws_queue_free(JSRuntime *rt, struct list_head *queue);

/* What a Close frame without a code stands for. Not a code to send. */
#define TJS_WS_CLOSE_NO_CODE 1005

#define TJS_WS_CLOSE_REASON_MAX 123

/* The Close frame we send. It goes after all messages in the queue. */
typedef struct {
    bool started;
    bool sent;
    uint16_t code;
    uint8_t reason_len;
    char reason[TJS_WS_CLOSE_REASON_MAX];
} TJSWsClose;

/* Keeps what the Close frame is to say. A reason that is too long is cut. */
void tjs__ws_close_start(TJSWsClose *close, int code, const char *reason, size_t len);
/* Has lws send the frame and wait for the peer's answer. To be called when the
 * connection is writable, the callback then has to return the result to lws. */
int tjs__ws_close_send(TJSWsClose *close, struct lws *wsi);

#endif
