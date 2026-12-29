// HTTP/3 has 2 seconds to answer before fetch() goes on over TCP. Requests that each give up
// sooner count together: on a network that drops UDP, a later one goes over TCP. Each used
// to start the 2 seconds again, so that all of them failed.

import assert from 'neko:assert';

import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const TIMEOUT = 1800;

const h3 = await serveH3ThroughRelay((_, { httpVersion }) => new Response(httpVersion));

h3.relay.holdToServer = true;

const get = () => h3.fetch('/', { signal: AbortSignal.timeout(TIMEOUT) }).then(r => r.text(), e => e.name);

assert.eq(await get(), 'TimeoutError', 'the first request waits for HTTP/3');
assert.eq(h3.relay.ports.length, 1, 'HTTP/3 was tried');

// The second one has 1.6 seconds left for TCP. A slow machine may need another.
let answer;

for (let i = 0; i < 4 && answer !== 'ok'; i++) {
    answer = await get();
}

assert.eq(answer, 'ok', 'a later request goes over TCP');

await h3.close();
