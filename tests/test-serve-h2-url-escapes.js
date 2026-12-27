import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';
import { targets } from './helpers/request-targets.js';

// As test-serve-url-escapes.js, over HTTP/2.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: req => new Response(req.url),
});

for (const target of targets) {
    assert.eq(await rawH2Request(server.port, 'GET', target, [], { authority: 'x' }), `https://x${target}`);
}
