// A server may answer before it has read the whole request body (RFC 9113
// §8.1), e.g. to report progress while it takes an upload in. The response
// headers must not end the request: the rest of the body still has to go out,
// and the response finishes once the server has it.
//
// Both servers advertise only "h2" via tls.alpn, so this can never pass over
// HTTP/1.1.

import assert from 'tjs:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { createRawH2Server } from './helpers/raw-h2-server.js';

const TIMEOUT_MS = tjs.env.TJS_GC_STRESS ? 25000 : 10000;
// Several times the 65535-byte send window, so most of the body is still to be
// sent when the response headers arrive.
const SIZE = 512 * 1024;

const enc = new TextEncoder();
const ac = new AbortController();
const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);

function put(port, body) {
    return fetch(`https://127.0.0.1:${port}/`, {
        method: 'PUT',
        body,
        duplex: 'half',
        allowInsecure: true,
        signal: ac.signal,
    });
}

async function testBufferedBody() {
    // tjs.serve has the whole of a body with a Content-Length before it answers.
    const server = await createRawH2Server({ earlyResponse: true });

    try {
        const r = await put(server.port, new Uint8Array(SIZE));

        assert.eq(r.status, 200);
        assert.eq(await r.text(), String(SIZE), 'buffered body: sent whole after an early response');
    } finally {
        server.close();
    }
}

async function testStreamedBody() {
    const server = tjs.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls: { cert, key, alpn: [ 'h2' ] },
        fetch: req => new Response(new ReadableStream({
            async start(controller) {
                controller.enqueue(enc.encode('early '));

                const body = new Uint8Array(await req.arrayBuffer());

                controller.enqueue(enc.encode(`${body.length} ${body.at(-1)}`));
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
                controller.enqueue(new Uint8Array(SIZE).fill(7));
                controller.close();
            },
        }));

        assert.eq(r.status, 200);
        responded.resolve();
        assert.eq(await r.text(), `early ${SIZE + 10} 7`, 'streamed body: sent whole after an early response');
    } finally {
        await server.close();
    }
}

try {
    await testBufferedBody();
    await testStreamedBody();
} finally {
    clearTimeout(timer);
}
