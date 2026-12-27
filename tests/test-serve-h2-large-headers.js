import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawH2Request } from './helpers/raw-h2-client.js';

// As test-serve-large-headers.js, over HTTP/2, where a frame has at most 16384 bytes unless the client
// says otherwise: the rest of the headers goes in CONTINUATION frames.

const HEADERS = 1;
const CONTINUATION = 9;
const END_HEADERS = 4;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch(req) {
        const [ , kind, size ] = new URL(req.url).pathname.split('/');
        const headers = { 'x-large': 'a'.repeat(size) };

        return new Response(kind === 'streaming' ? new Blob([ 'ok' ]).stream() : 'ok', { headers });
    },
});

for (const kind of [ 'buffered', 'streaming' ]) {
    for (const size of [ 18000, 100000 ]) {
        const frames = [];
        let block = '';
        const body = await rawH2Request(server.port, 'GET', `/${kind}/${size}`, [], {
            onFrame(type, flags, payload) {
                if (type === HEADERS || type === CONTINUATION) {
                    frames.push([ type, payload.length <= 16384, !!(flags & END_HEADERS) ]);
                    block += new TextDecoder().decode(payload);
                }
            },
        });
        const last = frames.length - 1;

        assert.eq(body, 'ok', `body, ${kind}, ${size}`);
        assert.ok(block.includes('a'.repeat(size)), `the header, ${kind}, ${size}`);
        assert.ok(last > 0, `more than one frame, ${kind}, ${size}`);
        assert.eq(frames, frames.map((_, i) => [ i ? CONTINUATION : HEADERS, true, i === last ]), `${kind}, ${size}`);
    }
}
