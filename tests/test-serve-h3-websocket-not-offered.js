import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// As over HTTP/2: neko.serve only takes WebSockets over HTTP/1.1, and must not say anything else.

const ENABLE_CONNECT_PROTOCOL = 0x8;
const H3_MESSAGE_ERROR = 0x10e;
let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    websocket: { message() {} },
    fetch() {
        calls++;

        return new Response();
    },
});
const request = { method: 'CONNECT', path: '/', protocol: 'websocket' };
const { settings, reset } = await requestOverH3(server.port, { request });

assert.ok(settings, 'got the settings');
assert.eq(ENABLE_CONNECT_PROTOCOL in settings, false, 'they do not offer it');
assert.eq(reset, H3_MESSAGE_ERROR, 'the stream is reset');
assert.eq(calls, 0, 'the handler is not called');
