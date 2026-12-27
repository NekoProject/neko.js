import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// A client can send its next request as soon as it has the headers of a response without a body, which
// may be before the server is done with it. lws closes a connection after 64 requests in a row that
// came too early, so none of these may count as such.

const CONNECTIONS = 6;
const REQUESTS = 70;

const { signal, done } = deadline(20000);

// In a process of its own, so that clients get their turn while the server is at the request of another.
// It takes its time for that, or they would not always be fast enough.
const server = neko.spawn([ neko.exePath, 'eval', `
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        fetch(req) {
            for (const end = performance.now() + 3; performance.now() < end;);

            return new Response(req.method === 'HEAD' ? 'body' : null);
        },
    });

    console.log(server.port);
` ], { stdout: 'pipe' });
const { value } = await server.stdout.getReader().read();
const port = Number(new TextDecoder().decode(value));

async function answered(method) {
    const { readable, writable } = await (await neko.connect('tcp', '127.0.0.1', port)).opened;
    const reader = readable.getReader();
    const writer = writable.getWriter();
    const request = new TextEncoder().encode(`${method} / HTTP/1.1\r\nHost: x\r\n\r\n`);

    for (let n = 0; n < REQUESTS; n++) {
        signal.throwIfAborted();
        await writer.write(request);

        const { done: closed } = await reader.read();

        if (closed) {
            return n;
        }
    }

    return REQUESTS;
}

try {
    for (const method of [ 'GET', 'HEAD' ]) {
        const counts = await Promise.all(Array.from({ length: CONNECTIONS }, () => answered(method)));

        assert.eq(counts, Array(CONNECTIONS).fill(REQUESTS), method);
    }
} finally {
    server.kill();
}

done();
