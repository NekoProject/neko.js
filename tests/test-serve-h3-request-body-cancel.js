import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// As test-serve-request-body-cancel.js, over HTTP/3. The handler cancels the body at the headers,
// and the DATA frames are right behind them.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    async fetch(req) {
        await req.body?.cancel();

        return new Response(`${req.method} answered`);
    },
});

const { body } = await requestOverH3(server.port, { request: { method: 'POST', body: [ 'one', 'two' ] } });

assert.eq(body, 'POST answered');
assert.eq((await requestOverH3(server.port)).body, 'GET answered', 'the server goes on');
