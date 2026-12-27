import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// An empty line of a header does not take away what the lines before it said. Over
// HTTP/3 a client could hide a header in this way that a proxy had added.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: req => new Response(`${req.headers.get('x-forwarded-for')} | ${req.headers.get('x-other')}`),
});

const headers = [ 'x-forwarded-for', 'x-other' ].flatMap(name => [ [ name, 'one' ], [ name, '' ] ]);
const { body } = await requestOverH3(server.port, { request: { headers } });

for (const value of body.split(' | ')) {
    assert.ok(/^one, ?$/.test(value), body);
}
