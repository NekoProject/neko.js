import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// As test-serve-body-error.js, over HTTP/2: the stream is reset. The code matters: Node's client takes
// CANCEL for the end of the body, not for an error.

const RST_STREAM = 3;
const INTERNAL_ERROR = 2;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: () => new Response(new ReadableStream({
        start(controller) {
            controller.enqueue(new TextEncoder().encode('first'));
            setTimeout(() => controller.error(new Error('interrupted')), 50);
        },
    })),
});

const resets = [];
const body = await rawH2Request(server.port, 'GET', '/', [], {
    onFrame(type, flags, payload) {
        if (type === RST_STREAM) {
            resets.push(...payload);
        }
    },
});

assert.eq(body, null, 'the response does not end');
assert.eq(resets, [ 0, 0, 0, INTERNAL_ERROR ], 'error code');
