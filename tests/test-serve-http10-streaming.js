import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// HTTP/1.0 has no chunked encoding: a streaming response goes out as it is, and ends with the
// connection, even if the client asks to keep that. As with Node.

const { signal, done } = deadline(5000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: (_req, { httpVersion }) => new Response(new ReadableStream({
        async start(controller) {
            controller.enqueue(new TextEncoder().encode('HTTP/'));
            await new Promise(resolve => setTimeout(resolve, 20));
            controller.enqueue(new TextEncoder().encode(httpVersion));
            controller.close();
        },
    })),
});

for (const connection of [ '', 'Connection: keep-alive\r\n' ]) {
    const answer = await rawHttp1(server.port, `GET / HTTP/1.0\r\nHost: x\r\n${connection}\r\n`, signal);
    const [ head, body ] = answer.split('\r\n\r\n');

    assert.eq(body, 'HTTP/1.0', connection);
    assert.ok(!/transfer-encoding|keep-alive/i.test(head), head);
}

done();
