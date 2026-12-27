import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { readByob } from './helpers/read-byob.js';

// A handler can read the body of a request into a buffer of its own, over HTTP/1.1 and
// HTTP/2, whether it comes at once or in pieces, and so can the client with the answer.

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function pieces() {
    const chunks = [ 'hello', ' ', 'world' ];

    return new ReadableStream({
        async pull(controller) {
            await sleep(20);

            if (chunks.length > 0) {
                controller.enqueue(new TextEncoder().encode(chunks.shift()));
            } else {
                controller.close();
            }
        },
    });
}

for (const [ scheme, options ] of [ [ 'http', {} ], [ 'https', { tls: { cert, key, alpn: [ 'h2' ] } } ] ]) {
    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        ...options,
        fetch: async req => new Response(await readByob(req.body, 4)),
    });

    for (const [ name, body ] of [ [ 'at once', 'hello world' ], [ 'in pieces', pieces() ] ]) {
        const response = await fetch(`${scheme}://127.0.0.1:${server.port}/`, {
            method: 'POST',
            body,
            duplex: 'half',
            allowInsecure: true,
            signal: AbortSignal.timeout(5000),
        });

        assert.eq(await readByob(response.body, 4), 'hello world', `${scheme}, ${name}`);
    }
}
