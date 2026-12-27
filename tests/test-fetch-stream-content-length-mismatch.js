// A ReadableStream body that turns out longer or shorter than the Content-Length
// the caller set rejects fetch(), as in Node, and the server never gets the whole
// request.
import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

for (const tls of [ undefined, { cert, key, alpn: [ 'h2' ] } ]) {
    const taken = [];
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls,
        fetch: async req => {
            taken.push(await req.text());

            return new Response('ok');
        },
    });

    try {
        for (const [ length, chunks ] of [ [ 5, 3 ], [ 10, 3 ] ]) {
            const what = `${tls ? 'h2' : 'http'}, ${chunks * 2} bytes for ${length}`;
            let i = 0;
            let cancelled = false;

            const error = await fetch(`${tls ? 'https' : 'http'}://127.0.0.1:${server.port}/`, {
                method: 'POST',
                body: new ReadableStream({
                    async pull(controller) {
                        await new Promise(resolve => setTimeout(resolve, 5));

                        if (i++ < chunks) {
                            controller.enqueue(new TextEncoder().encode('da'));
                        } else {
                            controller.close();
                        }
                    },
                    cancel() {
                        cancelled = true;
                    },
                }, { highWaterMark: 0 }),
                duplex: 'half',
                headers: { 'content-length': String(length) },
                allowInsecure: true,
                signal: AbortSignal.timeout(10_000),
            }).catch(e => e);

            assert.ok(error instanceof TypeError && /content-length/i.test(error.message), `${what}: ${error}`);
            assert.eq(cancelled, chunks * 2 > length, `${what}: the rest of the stream is cancelled`);
        }

        assert.eq(taken.filter(body => body !== undefined).length, 0, `the server took ${JSON.stringify(taken)}`);
    } finally {
        await server.close();
    }
}
