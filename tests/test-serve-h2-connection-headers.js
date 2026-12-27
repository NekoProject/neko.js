import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// Headers about an HTTP/1.1 connection make a response malformed over HTTP/2: Node's client, for one,
// fails the stream. So they are left out. Those of the handler's own, and content-length, are not.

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
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: req => new Response(req.url.endsWith('/streaming') ? new Blob([ 'ok' ]).stream() : 'ok', {
        headers: { ...headers, 'x-named': 'kept' },
    }),
});

for (const path of [ '/buffered', '/streaming' ]) {
    let head = '';
    const body = await rawH2Request(server.port, 'GET', path, [], {
        onFrame(type, _flags, payload) {
            if (type === 1 /* HEADERS */) {
                head += new TextDecoder().decode(payload);
            }
        },
    });

    assert.eq(body, 'ok', `body, ${path}`);
    assert.ok(head.includes('x-named'), `x-named, ${path}`);
    assert.eq(Object.keys(headers).filter(name => head.includes(name)), [], path);

    if (path === '/buffered') {
        assert.ok(head.includes('content-length'), 'content-length');
    }
}
