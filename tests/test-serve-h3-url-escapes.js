import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';
import { targets } from './helpers/request-targets.js';

// As test-serve-url-escapes.js, over HTTP/3.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: req => new Response(req.url),
});

for (const path of targets) {
    const { body } = await requestOverH3(server.port, { request: { path, authority: 'x' } });

    assert.eq(body, `https://x${path}`);
}
