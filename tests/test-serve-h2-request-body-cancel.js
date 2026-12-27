import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// As test-serve-request-body-cancel.js, over HTTP/2.

const canceled = Promise.withResolvers();
const sent = Promise.withResolvers();

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    async fetch(req) {
        if (req.method === 'POST') {
            await req.body.cancel();
            canceled.resolve();
            await sent.promise;
        }

        return new Response(`${req.method} answered`);
    },
});

const answer = await rawH2Request(server.port, 'POST', '/', [
    'one', () => canceled.promise, 'two', 50, 'end', 50, () => sent.resolve(),
]);

assert.eq(answer, 'POST answered');
assert.eq(await rawH2Request(server.port, 'GET', '/'), 'GET answered', 'the server goes on');
