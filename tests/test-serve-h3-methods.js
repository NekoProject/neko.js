import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// Over HTTP/3 the handler gets every method as it is spelled, as over HTTP/2.

const H3_MESSAGE_ERROR = 0x10e;
let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    async fetch(req) {
        calls++;

        return new Response(`${req.method} ${req.body && JSON.stringify(await req.text())}`);
    },
});
const send = (method, path = '/', body) => requestOverH3(server.port, { request: { method, path, body } });
const methods = [ 'PROPFIND', 'DELETE', 'TRACE', 'FOO', 'patch', 'get' ];

for (const method of methods) {
    assert.eq((await send(method, '/', [ 'data' ])).body, `${method} "data"`, method);
    assert.eq((await send(method)).body, `${method} null`, `${method} without a body`);
}

assert.eq((await send('A/B')).reset, H3_MESSAGE_ERROR, 'A/B is not a method');
assert.ok((await send('CONNECT', null)).body.includes('405'), 'CONNECT is not allowed');
assert.eq(calls, 2 * methods.length, 'the handler gets neither of the two');
