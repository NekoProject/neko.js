import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// As test-serve-request-target.js, over HTTP/2: :path is a path, but for the "*" of an OPTIONS.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: req => new Response(req.url),
});
const get = (method, path) => rawH2Request(server.port, method, path, [], { authority: 'x' });

assert.eq(await get('OPTIONS', '*'), 'https://x/');
assert.eq(await get('GET', '/a'), 'https://x/a');

for (const path of [ '*', 'a', '.evil/a', 'https://y/a' ]) {
    assert.eq(await get('GET', path), 'Bad Request', path);
}
