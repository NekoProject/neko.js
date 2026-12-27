// A request whose response headers arrive before its body is sent may go idle
// afterwards, like any other (test-fetch-h2-idle-body.js): lws closes an h2
// client connection after 15 s without a frame from the server, which must
// happen neither while the rest of the request body is still to come nor while
// the rest of the response is.
//
// Both servers advertise only "h2" via tls.alpn, so this can never pass over
// HTTP/1.1. The cases run concurrently to stay under the runner's 30 s per-test
// timeout.

import assert from 'tjs:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { createRawH2Server } from './helpers/raw-h2-server.js';

// Above lws's 15 s client rx timeout.
const IDLE_MS = 17000;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const enc = new TextEncoder();

function put(port, body) {
    return fetch(`https://127.0.0.1:${port}/`, { method: 'PUT', body, duplex: 'half', allowInsecure: true });
}

async function testIdleRequestBody() {
    // tjs.serve puts a time limit on a request body that stops arriving.
    const server = await createRawH2Server({ earlyResponse: true });

    try {
        const responded = Promise.withResolvers();
        const r = await put(server.port, new ReadableStream({
            async start(controller) {
                controller.enqueue(new Uint8Array(10));
                await responded.promise;
                await sleep(IDLE_MS);
                controller.enqueue(new Uint8Array(3));
                controller.close();
            },
        }));

        assert.eq(r.status, 200);
        responded.resolve();
        assert.eq(await r.text(), '13', 'the rest of the request body was sent after the idle period');
    } finally {
        server.close();
    }
}

async function testIdleResponseBody() {
    // tjs.serve calls the handler before it has the body only for a streamed one.
    const server = tjs.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls: { cert, key, alpn: [ 'h2' ] },
        fetch: req => new Response(new ReadableStream({
            async start(controller) {
                controller.enqueue(enc.encode('early '));

                const body = await req.arrayBuffer();

                await sleep(IDLE_MS);
                controller.enqueue(enc.encode(String(body.byteLength)));
                controller.close();
            },
        })),
    });

    try {
        const responded = Promise.withResolvers();
        const r = await put(server.port, new ReadableStream({
            async start(controller) {
                controller.enqueue(new Uint8Array(10));
                await responded.promise;
                controller.enqueue(new Uint8Array(3));
                controller.close();
            },
        }));

        assert.eq(r.status, 200);
        responded.resolve();
        assert.eq(await r.text(), 'early 13', 'the rest of the response arrived after the idle period');
    } finally {
        await server.close();
    }
}

await Promise.all([ testIdleRequestBody(), testIdleResponseBody() ]);
