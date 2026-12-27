// The caller can tell the length of a ReadableStream body with Content-Length.
// The body then goes out as it is, not chunked, as in Node.
import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

const TIMEOUT_MS = neko.env.TJS_GC_STRESS ? 60_000 : 10_000;

const transports = [
    { name: 'http', scheme: 'http', version: '1.1' },
    { name: 'https/h1', scheme: 'https', tls: { cert, key, alpn: [ 'http/1.1' ] }, version: '1.1' },
    { name: 'https/h2', scheme: 'https', tls: { cert, key, alpn: [ 'h2' ] }, version: '2' },
];

// Each chunk has bytes of its own, so that one lost or out of order shows.
const chunksOf = sizes => sizes.map((size, i) => new Uint8Array(size).fill(65 + i));

function streamOf(chunks) {
    let i = 0;

    return new ReadableStream({
        async pull(controller) {
            await new Promise(resolve => setTimeout(resolve, 5));

            if (i < chunks.length) {
                controller.enqueue(chunks[i++]);
            } else {
                controller.close();
            }
        },
    });
}

for (const { name, scheme, tls, version } of transports) {
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls,
        fetch: async (req, info) => new Response(await req.arrayBuffer(), {
            headers: {
                'x-seen': `${info.httpVersion} ${req.headers.get('content-length')} ${req.headers.get('transfer-encoding')}`,
            },
        }),
    });

    try {
        // Larger than one write and than the first h2 send window; empty.
        for (const sizes of [ [ 2, 2 ], [ 1, 20_000, 70_000, 200_000 ], [] ]) {
            const body = await new Blob(chunksOf(sizes)).text();
            const r = await fetch(`${scheme}://127.0.0.1:${server.port}/`, {
                method: 'POST',
                body: streamOf(chunksOf(sizes)),
                duplex: 'half',
                headers: { 'content-length': String(body.length) },
                allowInsecure: true,
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });

            assert.eq(r.headers.get('x-seen'), `${version} ${body.length} null`, `${name}: headers`);
            assert.ok(await r.text() === body, `${name}: ${body.length} bytes intact`);
        }
    } finally {
        await server.close();
    }
}
