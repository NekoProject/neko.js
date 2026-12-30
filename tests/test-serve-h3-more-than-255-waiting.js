// More than 255 requests on one HTTP/3 connection wait for their answers at the same time.
// lws counted them in 8 bits, and an assertion ended a Debug build at the 256th.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const REQUESTS = neko.env.TJS_GC_STRESS ? 10 : 300; // neko.serve allows 400

const { signal, done } = deadline(25000);
const all = Promise.withResolvers();
let waiting = 0;
const h3 = await serveH3ThroughRelay(async (_, { httpVersion }) => {
    if (++waiting === REQUESTS) {
        all.resolve();
    }

    await all.promise;

    return new Response(httpVersion);
});
const versions = await Promise.all(Array.from({ length: REQUESTS },
    async () => (await h3.fetch('/', { signal })).text()));

assert.eq(versions, Array(REQUESTS).fill('3'));
assert.eq(waiting, REQUESTS, 'requests');
assert.eq(h3.relay.ports.length, 1, 'connections');

done();
await h3.close();
