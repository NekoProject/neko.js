// Requests to an origin share its HTTP/3 connection, whether they come one after
// the other or at the same time.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const { signal, done } = deadline(15000);
const h3 = await serveH3ThroughRelay((req, { httpVersion }) => new Response(httpVersion));
const version = async init => (await h3.fetch('/', { signal, ...init })).text();

for (let i = 0; i < 4; i++) {
    assert.eq(await version(), '3', `request ${i}`);
}

const versions = await Promise.all([ version(), version({ method: 'POST', body: 'x' }), version() ]);

assert.eq(versions, [ '3', '3', '3' ], 'requests at the same time');
assert.eq(h3.relay.ports.length, 1, 'connections');

done();
await h3.close();
