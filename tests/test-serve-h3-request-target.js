import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// As test-serve-h2-request-target.js, over HTTP/3.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: req => new Response(req.url),
});
const get = async (method, path) =>
    (await requestOverH3(server.port, { request: { method, path, authority: 'x' } })).body;

assert.eq(await get('OPTIONS', '*'), 'https://x/');
assert.eq(await get('GET', '*'), 'Bad Request');
assert.eq(await get('GET', 'a'), 'Bad Request');
