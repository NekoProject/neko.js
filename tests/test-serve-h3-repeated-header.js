import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// As test-serve-repeated-header.js, over HTTP/3.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: req => new Response(`${req.headers.get('x-user')} | ${req.headers.get('x-other')}`),
});

const headers = [ [ 'x-user', 'one' ], [ 'x-other', 'other' ], [ 'x-user', 'two' ] ];

assert.eq((await requestOverH3(server.port, { request: { headers } })).body, 'one, two | other');
