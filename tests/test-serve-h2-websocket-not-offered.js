import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// neko.serve only takes WebSockets over HTTP/1.1, so it must not say that it does over HTTP/2, or a client
// would not go and open an HTTP/1.1 connection. One that asks anyway is refused, as by Node.

const RST_STREAM = 0x3;
const SETTINGS = 0x4;
const ENABLE_CONNECT_PROTOCOL = 0x8;
const PROTOCOL_ERROR = 0x1;

const settings = [];
let reset;
let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    websocket: { message() {} },
    fetch() {
        calls++;

        return new Response();
    },
});

await rawH2Request(server.port, 'CONNECT', '/', [ '' ], {
    protocol: 'websocket',
    onFrame(type, _flags, payload) {
        if (type === SETTINGS) {
            for (let i = 0; i < payload.length; i += 6) {
                settings.push(payload[i] << 8 | payload[i + 1]);
            }
        } else if (type === RST_STREAM) {
            reset = payload[3];
        }
    },
});

assert.ok(settings.length > 0, 'got the settings');
assert.eq(settings.includes(ENABLE_CONNECT_PROTOCOL), false, 'they do not offer it');
assert.eq(reset, PROTOCOL_ERROR, 'the stream is reset');
assert.eq(calls, 0, 'the handler is not called');
