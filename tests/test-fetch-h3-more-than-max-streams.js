// More requests at once than the server allows streams on an HTTP/3 connection wait, and go
// as it allows more. One stream too many used to end the connection.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const REQUESTS = 450; // neko.serve allows 400

const { signal, done } = deadline(25000);
const h3 = await serveH3ThroughRelay((_, { httpVersion }) => new Response(httpVersion));
const version = async () => (await h3.fetch('/', { signal })).text();

// Those at once are to find the connection there.
assert.eq(await version(), '3');

const versions = await Promise.all(Array.from({ length: REQUESTS }, version));

assert.eq(versions, Array(REQUESTS).fill('3'));
assert.eq(h3.relay.ports.length, 1, 'connections');

done();
await h3.close();
