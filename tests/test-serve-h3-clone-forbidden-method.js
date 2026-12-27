import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// A TRACE or TRACK that came over HTTP/3 can be cloned like one over HTTP/2.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    async fetch(req) {
        const clone = req.clone();

        return new Response([ clone.method, await clone.text(), await req.text() ].join());
    },
});

for (const method of [ 'TRACE', 'TRACK' ]) {
    const { body } = await requestOverH3(server.port, { request: { method, path: '/', body: [ 'data' ] } });

    assert.eq(body, `${method},data,data`, method);
}
