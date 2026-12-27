import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// As test-serve-invalid-host.js, over HTTP/2, which has :authority instead of a Host.

let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch() {
        calls++;

        return new Response('ok');
    },
});

for (const authority of [ 'a b', 'x:99999', '[::1', 'x\\admin?', 'x/admin', 'x?', 'x#' ]) {
    assert.eq(await rawH2Request(server.port, 'GET', '/', [], { authority }), 'Bad Request', authority);
    assert.eq(await rawH2Request(server.port, 'POST', '/', [ 'one', 'end' ], { authority }), 'Bad Request',
        `${authority}, with a body`);
}

assert.eq(calls, 0, 'the handler is not called');
assert.eq(await rawH2Request(server.port, 'GET', '/'), 'ok', 'the server goes on');
