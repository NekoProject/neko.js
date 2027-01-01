import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { requestThenEnd } from './helpers/request-then-end.js';

// neko.serve does not keep the connection of a client that has ended its side: not after the response, and not
// for one that comes later, like Node. The client may just as well have gone, and nothing else tells of that.

const { signal, done } = deadline(20_000);
const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
const ended = Promise.withResolvers();

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    async fetch(req) {
        if (new URL(req.url).pathname === '/later') {
            // Not before the client sees the end of the connection.
            await ended.promise;
        }

        return new Response('hello');
    },
});
const ask = path => Promise.race([
    requestThenEnd(server.port, `GET ${path} HTTP/1.1\r\nHost: localhost\r\n\r\n`),
    aborted,
]);

assert.eq(await ask('/later'), '');
ended.resolve();

const start = performance.now();
const answer = await ask('/');
const took = performance.now() - start;

assert.ok(answer.endsWith('hello'), answer);
// An idle connection is closed after 5 seconds.
assert.ok(took < 4000, `${took} ms`);
done();
