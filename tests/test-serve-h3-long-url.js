import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// As test-serve-long-url.js, over HTTP/3.

let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch(req) {
        calls++;

        return new Response(`${req.url.length} ${/a*$/.exec(req.url)[0].length}`);
    },
});
const request = path => requestOverH3(server.port, { request: { path, authority: 'x' } });

for (const length of [ 2400, 4096, 15000 ]) {
    for (const start of [ '/', '/x?q=' ]) {
        const { body } = await request(start.padEnd(length, 'a'));

        assert.eq(body, `${'https://x'.length + length} ${length - start.length}`, start);
    }
}

calls = 0;

for (const start of [ '/', '/x?q=' ]) {
    assert.ok((await request(start.padEnd(17000, 'a'))).body.includes('431'), start);
}

assert.eq(calls, 0, 'the handler is not called');
