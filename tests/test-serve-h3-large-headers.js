import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// As test-serve-large-headers.js, over HTTP/3.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch(req) {
        const headers = { 'x-large': 'a'.repeat(40000) };

        return new Response(req.url.endsWith('/streaming') ? new Blob([ 'ok' ]).stream() : 'ok', { headers });
    },
});

for (const path of [ '/buffered', '/streaming' ]) {
    const { head, body } = await requestOverH3(server.port, { request: { path } });

    assert.ok(head.includes('a'.repeat(40000)), `the header, ${path}`);
    assert.eq(body, 'ok', `body, ${path}`);
}
