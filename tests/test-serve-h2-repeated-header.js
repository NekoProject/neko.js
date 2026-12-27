import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// As test-serve-repeated-header.js, over HTTP/2.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: req => new Response(`${req.headers.get('x-user')} | ${req.headers.get('x-other')}`),
});

const headers = [ [ 'x-user', 'one' ], [ 'x-other', 'other' ], [ 'x-user', 'two' ] ];

assert.eq(await rawH2Request(server.port, 'GET', '/', [], { headers }), 'one, two | other');
