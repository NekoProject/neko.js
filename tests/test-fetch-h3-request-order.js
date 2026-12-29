// Requests made at once reach the handler of an HTTP/3 server in the order of the calls.
// The client used to send the last first, and the server started those that came in one
// packet from the last.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const REQUESTS = 50;

const ids = Array.from({ length: REQUESTS }, (_, i) => i);
const { signal, done } = deadline(20000);
const order = [];
const h3 = await serveH3ThroughRelay((req, { httpVersion }) => {
    order.push(Number(new URL(req.url).search.slice(1)));

    return new Response(httpVersion);
});

const versions = await Promise.all(ids.map(async i => (await h3.fetch(`/?${i}`, { signal })).text()));

assert.eq(versions, Array(REQUESTS).fill('3'));
assert.eq(order, ids);

done();
await h3.close();
