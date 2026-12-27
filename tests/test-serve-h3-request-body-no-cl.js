import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// An HTTP/3 request body needs no content-length: the end of the stream ends it,
// also when that comes with the HEADERS (an empty body).

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: async req => new Response(`${req.method} ${JSON.stringify(await req.text())}`),
});

for (const method of [ 'POST', 'PUT', 'PATCH' ]) {
    for (const body of [ [ 'hello ', 'world' ], [ '' ], [] ]) {
        const { body: answer } = await requestOverH3(server.port, { request: { method, body } });

        assert.eq(answer, `${method} ${JSON.stringify(body.join(''))}`, `${body.length} DATA frames`);
    }
}
