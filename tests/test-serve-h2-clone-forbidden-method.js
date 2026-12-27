import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// Over HTTP/2 a TRACK gets to the handler as well, and either method may come with a
// body, which the clone has too.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    async fetch(req) {
        const clone = req.clone();

        return new Response([ clone.method, await clone.text(), await req.text() ].join());
    },
});

for (const method of [ 'TRACE', 'TRACK' ]) {
    assert.eq(await rawH2Request(server.port, method, '/', [ 'data', 'end' ]), `${method},data,data`, method);
    assert.eq(await rawH2Request(server.port, method, '/'), `${method},,`, `${method} without a body`);
}
