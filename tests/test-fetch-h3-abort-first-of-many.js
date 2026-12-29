// Requests made at the same time wait for the HTTP/3 connection of the first one. If that
// one is aborted before the connection is up, the others share another, and do not each
// make their own.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const { signal, done } = deadline(15000);
const h3 = await serveH3ThroughRelay((_, { httpVersion }) => new Response(httpVersion));
const ac = new AbortController();

h3.relay.holdToServer = true;

const first = h3.fetch('/', { signal: ac.signal }).catch(e => e);
const others = Array.from({ length: 5 }, async () => (await h3.fetch('/', { signal })).text());

while (!h3.relay.ports.length) {
    signal.throwIfAborted();
    await new Promise(r => setTimeout(r, 10));
}

ac.abort();
h3.relay.holdToServer = false;

assert.eq((await first).name, 'AbortError');
assert.eq(await Promise.all(others), Array(5).fill('3'));
assert.eq(h3.relay.ports.length, 2, 'connections');

done();
await h3.close();
