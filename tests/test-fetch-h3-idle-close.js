// The client closes an HTTP/3 connection a few seconds after its last request.
// It must not take the control streams, which stay open as long as the
// connection does, for requests, and keep the connection for them.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const { signal, done } = deadline(12000);
const h3 = await serveH3ThroughRelay((req, { httpVersion }) => new Response(httpVersion));

assert.eq(await (await h3.fetch('/', { signal })).text(), '3');
await h3.closedByClient(signal);
assert.eq(h3.relay.ports.length, 1, 'connections');

done();
await h3.close();
