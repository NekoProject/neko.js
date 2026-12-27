import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';

// A handler that answers a request whose body was cut off answers nobody. That must not touch the memory
// of the request, which is gone, while another one goes on. Over TLS, where lws notices the end of the
// connection while the handler still waits for the body.

const { signal, done } = deadline(10000);
const { promise: untilAborted, resolve: endOther } = Promise.withResolvers();
const answers = {
    '/empty': () => new Response(null, { status: 400 }),
    '/buffered': () => new Response('bad', { status: 400 }),
    '/streaming': () => new Response(new Blob([ 'bad' ]).stream()),
    '/fails': () => new Response(new ReadableStream({ start: controller => controller.error(new Error('bad')) })),
};
const aborted = [];

console.error = () => {};

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'http/1.1' ] },
    async fetch(req) {
        const { pathname } = new URL(req.url);

        if (pathname === '/other') {
            await untilAborted;

            return new Response('goes on');
        }

        try {
            await req.text();
        } catch {
            aborted.push(pathname);
        }

        return answers[pathname]();
    },
});
const { port } = server;
const other = fetch(`https://127.0.0.1:${port}/other`, { allowInsecure: true, signal });

for (const path of Object.keys(answers)) {
    const connection = await neko.connect('tls', '127.0.0.1', port, { verifyPeer: false, alpn: [ 'http/1.1' ] });
    const writer = (await connection.opened).writable.getWriter();

    await writer.write(new TextEncoder().encode(
        `POST ${path} HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n4\r\npart\r\n`));
    await new Promise(resolve => setTimeout(resolve, 50));
    await writer.close();

    while (aborted.at(-1) !== path) {
        signal.throwIfAborted();
        await new Promise(resolve => setTimeout(resolve, 5));
    }
}

endOther();
assert.eq(await (await other).text(), 'goes on');
done();
