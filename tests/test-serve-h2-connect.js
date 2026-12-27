import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// A CONNECT has neither :scheme nor :path. It is answered with a 405, without the handler hearing of it
// and without closing the connection, which may have other requests.

const GOAWAY = 0x7;
const frames = [];
let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch() {
        calls++;

        return new Response();
    },
});
const answer = await rawH2Request(server.port, 'CONNECT', null, [ 'end' ], { onFrame: type => frames.push(type) });

assert.ok(answer?.includes('405'), `answered with a 405: ${answer}`);
assert.eq(frames.includes(GOAWAY), false, 'the connection stays open');
assert.eq(calls, 0, 'the handler is not called');
