// Requests made at the same time to a server that is known to have HTTP/3 share the
// connection that the first of them opens. Each used to open one of its own. Those for
// which the server allows no stream yet wait on the same connection.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const REQUESTS = 450; // neko.serve allows 400

const { signal, done } = deadline(25000);
const h3 = await serveH3ThroughRelay((_, { httpVersion }) => new Response(httpVersion));
const versions = await Promise.all(Array.from({ length: REQUESTS },
    async () => (await h3.fetch('/', { signal })).text()));

assert.eq(versions, Array(REQUESTS).fill('3'));
assert.eq(h3.relay.ports.length, 1, 'connections');

done();
await h3.close();
