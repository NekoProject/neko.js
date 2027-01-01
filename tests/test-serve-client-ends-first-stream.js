import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';
import { requestThenEnd } from './helpers/request-then-end.js';

// When a client ends its side in the middle of a streamed response, it gets what there is so far, and it can tell
// that this is not all of it. The stream is cancelled at once: the client may just as well have gone.

const { signal, done } = deadline(20_000);
const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
// More than fits into the buffers of the sockets, so that it is still going when the stream is cancelled.
const SIZE = 20_000_000;

async function run(tls) {
    const cancelled = Promise.withResolvers();

    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls,
        fetch: () => new Response(new ReadableStream({
            start(controller) {
                controller.enqueue(new Uint8Array(SIZE).fill(0x78));
                // The rest never comes.
            },
            cancel: () => cancelled.resolve(),
        })),
    });
    const answer = await requestThenEnd(server.port, 'GET / HTTP/1.1\r\nHost: localhost\r\n\r\n', {
        tls: Boolean(tls),
        // Give the server a moment to add what must not come any more: the end of the body.
        beforeRead: cancelled.promise.then(() => new Promise(resolve => setTimeout(resolve, 50))),
    });
    const body = answer.slice(answer.indexOf('\r\n\r\n') + 4);

    assert.eq(body.length, `${SIZE.toString(16)}\r\n\r\n`.length + SIZE);
    assert.ok(body.endsWith('x\r\n'), body.slice(-20));
}

await Promise.race([ Promise.all([ run(), run({ cert, key }) ]), aborted ]);
done();
