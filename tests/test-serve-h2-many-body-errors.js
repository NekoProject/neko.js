import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// Streams the server resets because their responses failed are not the client's doing. Unlike the ones
// a client resets, any number of them leaves the connection and the other requests on it alone.

const encoder = new TextEncoder();
const { promise: allFailed, resolve: endTheOther } = Promise.withResolvers();

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch(req) {
        const fails = req.url.endsWith('/fails');

        return new Response(new ReadableStream({
            async start(controller) {
                controller.enqueue(encoder.encode('first'));

                if (fails) {
                    setTimeout(() => controller.error(new Error('interrupted')), 1);
                } else {
                    await allFailed;
                    controller.enqueue(encoder.encode(', last'));
                    controller.close();
                }
            },
        }));
    },
});
const url = `https://127.0.0.1:${server.port}`;
const get = async path => (await fetch(url + path, { allowInsecure: true })).text();
const other = await fetch(url, { allowInsecure: true });

// More than the 200 in 10 s that lws lets a client reset.
for (let i = 0; i < 15; i++) {
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => get('/fails')));

    assert.ok(results.every(({ status }) => status === 'rejected'), 'all of them fail');
}

endTheOther();
assert.eq(await other.text(), 'first, last');
