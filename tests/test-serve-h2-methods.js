import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// Over HTTP/2 the handler gets every method as it is spelled, as with Node. What can't be a method
// resets the stream.

let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    async fetch(req) {
        calls++;

        return new Response(`${req.method} ${JSON.stringify(await req.text())}`);
    },
});
const methods = [ 'PROPFIND', 'REPORT', 'LOCK', 'TRACE', 'TRACK', 'FOO', 'patch', 'get', '!#$%&\'*+-.^_`|~' ];

for (const method of methods) {
    assert.eq(await rawH2Request(server.port, method, '/', [ 'data', 'end' ]), `${method} "data"`, method);
}

assert.eq(await rawH2Request(server.port, 'A/B', '/', [ 'data', 'end' ]), null, 'A/B is not a method');
assert.eq(calls, methods.length, 'the handler is not called for A/B');
