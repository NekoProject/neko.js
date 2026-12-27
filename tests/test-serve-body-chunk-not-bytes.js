import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// A response body can only have bytes. One with another chunk fails, as in Node, where write() throws:
// the client must not get a body that lacks the chunk but looks complete.

const { signal, done } = deadline(5000);
const { promise: cancelled, resolve: cancel } = Promise.withResolvers();

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response(new ReadableStream({
        pull(controller) {
            controller.enqueue('text');
        },
        cancel,
    })),
});

const answer = await rawHttp1(server.port, 'GET / HTTP/1.1\r\nHost: x\r\n\r\n', signal);

assert.ok(answer.startsWith('HTTP/1.1 200 OK\r\n'), 'the headers are out by then');
assert.ok(answer.endsWith('\r\n\r\n'), `neither a chunk nor the last one: ${JSON.stringify(answer)}`);
await cancelled;
done();
