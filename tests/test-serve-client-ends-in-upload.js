import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { requestThenEnd } from './helpers/request-then-end.js';

// A client that ends its side in the middle of an upload still gets an answer that was given before that. The
// handler hears at once that the body is not complete, not only when the answer is out.

const { signal, done } = deadline(20_000);
const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
// More than fits into the buffers of the sockets.
const SIZE = 30_000_000;
const failed = Promise.withResolvers();

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        req.text().then(() => failed.reject(new Error('complete')), failed.resolve);

        return new Response('x'.repeat(SIZE), { status: 413 });
    },
});
const answer = await Promise.race([
    requestThenEnd(server.port, 'POST / HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n', {
        beforeRead: failed.promise,
    }),
    aborted,
]);

assert.ok(answer.startsWith('HTTP/1.1 413 '), answer.slice(0, 100));
assert.eq(answer.length - answer.indexOf('\r\n\r\n') - 4, SIZE);
assert.eq((await failed.promise).name, 'TypeError');
done();
