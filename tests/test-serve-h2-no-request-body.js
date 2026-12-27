import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// A request whose HEADERS end the stream has no body, so there is none to read, as over HTTP/1.1.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: async req => new Response(String(req.body)),
});

for (const method of [ 'POST', 'DELETE', 'PROPFIND', 'GET' ]) {
    assert.eq(await rawH2Request(server.port, method, '/'), 'null', method);
}
