import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// When neko.serve closes a connection in the middle of a request, the handler hears that at once, also
// while the client leaves the connection open.

const { signal, done } = deadline(5000);
const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
const body = Promise.withResolvers();
const response = Promise.withResolvers();
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const text = req.text();

        if (new URL(req.url).pathname === '/body') {
            return text.then(() => body.resolve('complete'), error => body.resolve(error.name))
                .then(() => new Response('too late'));
        }

        text.catch(() => {});

        return new Response(new ReadableStream({
            start(controller) {
                controller.enqueue(new Uint8Array(1));
            },
            cancel() {
                response.resolve('cancelled');
            },
        }));
    },
});
const connections = [];

async function request(path) {
    const connection = await neko.connect('tcp', '127.0.0.1', server.port);
    const { readable, writable } = await connection.opened;
    const writer = writable.getWriter();
    const send = text => writer.write(new TextEncoder().encode(text));

    connections.push(connection);
    await send(`POST ${path} HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n`);
    // The handler has to be at work before the connection closes.
    await new Promise(resolve => setTimeout(resolve, 200));
    await send('not a chunk\r\n');

    for await (const _ of readable) {
        // Until the server has ended its side.
    }
}

try {
    await Promise.race([ Promise.all([ request('/body'), request('/stream') ]), aborted ]);
    assert.eq(await Promise.race([ body.promise, aborted ]), 'TypeError');
    assert.eq(await Promise.race([ response.promise, aborted ]), 'cancelled');
    done();
} finally {
    connections.forEach(connection => connection.close());
    await server.close();
}
