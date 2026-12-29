// The trailers of an HTTP/2 request end its body, as an empty DATA frame with END_STREAM does. Without a
// content-length nothing else tells the server, so a handler that read the body used to wait forever.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    async fetch(req) {
        calls++;

        return new Response(`${await req.text()} ${req.headers.get('x-checksum')}`);
    },
});

const upload = (steps, headers) => rawH2Request(server.port, 'POST', '/', steps, { headers });

assert.eq(await upload([ 100, 'hello', 100, 'trailers' ]), 'hello null', 'each frame on its own');
assert.eq(await upload([ 100, 'hello', 'trailers' ]), 'hello null', 'the trailers right after the body');
assert.eq(await upload([ 'hello', 'trailers' ]), 'hello null', 'everything at once');
assert.eq(await upload([ 100, 'trailers' ]), ' null', 'no body before the trailers');
assert.eq(await upload([ 100, 'hello', 100, 'trailers' ], [ [ 'content-length', '5' ] ]), 'hello null', 'a content-length');
assert.eq(calls, 5, 'the handler runs once per request');
