import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// As test-serve-h2-connection-headers.js, over HTTP/3.

const headers = {
    'connection': 'close, x-named',
    'keep-alive': 'timeout=5',
    'proxy-connection': 'close',
    'transfer-encoding': 'chunked',
    'upgrade': 'h2c',
};

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: req => new Response(req.url.endsWith('/streaming') ? new Blob([ 'ok' ]).stream() : 'ok', {
        headers: { ...headers, 'x-named': 'kept' },
    }),
});

for (const path of [ '/buffered', '/streaming' ]) {
    const { head, body } = await requestOverH3(server.port, { request: { path } });

    assert.eq(body, 'ok', `body, ${path}`);
    assert.ok(head.includes('x-named'), `x-named, ${path}`);
    assert.eq(Object.keys(headers).filter(name => head.includes(name)), [], path);
}
