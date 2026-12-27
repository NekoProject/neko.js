import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// A response whose body fails once the headers are out must not look complete: over HTTP/1.1 the
// connection closes without the last chunk. As with Node when the response is destroyed.

const { signal, done } = deadline(5000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response(new ReadableStream({
        start(controller) {
            controller.enqueue(new TextEncoder().encode('first'));
            setTimeout(() => controller.error(new Error('interrupted')), 50);
        },
    })),
});

const answer = await rawHttp1(server.port, 'GET / HTTP/1.1\r\nHost: x\r\n\r\n', signal);

assert.ok(answer.endsWith('\r\n\r\n5\r\nfirst\r\n'), `no last chunk: ${JSON.stringify(answer)}`);

const response = await fetch(`http://127.0.0.1:${server.port}/`);

assert.eq(response.status, 200);

const error = await response.text().then(() => null, e => e);

assert.ok(error instanceof TypeError, 'fetch says that the body is not complete');
done();
