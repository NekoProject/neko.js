import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// As test-serve-body-error.js, over HTTP/3: the stream is reset, with the counterpart of the code
// it gets over HTTP/2.

const H3_INTERNAL_ERROR = 0x102;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: () => new Response(new ReadableStream({
        start(controller) {
            controller.enqueue(new TextEncoder().encode('first'));
            setTimeout(() => controller.error(new Error('interrupted')), 50);
        },
    })),
});

assert.eq((await requestOverH3(server.port)).reset, H3_INTERNAL_ERROR);
