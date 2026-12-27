import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// As test-serve-long-url.js, over HTTP/2.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: req => new Response(req.url),
});
const base = `https://127.0.0.1:${server.port}`;

for (const start of [ '/', '/x?q=' ]) {
    const url = base + start.padEnd(2400, 'a');

    assert.ok(await (await fetch(url, { allowInsecure: true })).text() === url, start);
}
