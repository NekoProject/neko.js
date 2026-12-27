// A request with Connection: close gets an HTTP/3 connection of its own, which
// the client closes a few seconds after the response. The stream of the request
// must not stay behind: the connection would be kept for it.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const { signal, done } = deadline(12000);
const h3 = await serveH3ThroughRelay((req, { httpVersion }) => new Response(httpVersion));

for (let i = 0; i < 2; i++) {
    const res = await h3.fetch('/', { signal, headers: { Connection: 'close' } });

    assert.eq(await res.text(), '3');
}

assert.eq(h3.relay.ports.length, 2, 'connections');
await h3.closedByClient(signal);

done();
await h3.close();
