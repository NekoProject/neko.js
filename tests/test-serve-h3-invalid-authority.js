import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// As test-serve-invalid-host.js, over HTTP/3, which has :authority instead of a Host.

let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch() {
        calls++;

        return new Response('ok');
    },
});

for (const authority of [ 'a b', 'x:99999', '[::1', 'x\\admin?', 'x/admin', 'x?', 'x#' ]) {
    for (const request of [ { authority }, { authority, method: 'POST', body: [ 'one' ] } ]) {
        const { body } = await requestOverH3(server.port, { request });

        assert.eq(body, 'Bad Request', JSON.stringify(request));
    }
}

assert.eq(calls, 0, 'the handler is not called');
assert.eq((await requestOverH3(server.port)).body, 'ok', 'the server goes on');
