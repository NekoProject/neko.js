// An HTTP/3 connection can have as many uploads under way as the server allows streams, 400. The ninth
// used to be refused. fetch sent it again, some of them on connections of their own.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const UPLOADS = 100;

const { signal, done } = deadline(25000);
const h3 = await serveH3ThroughRelay(async req => new Response(await req.text()));

// Those at once are to find the connection there.
await (await h3.fetch('/', { signal })).text();

const bodies = Array.from({ length: UPLOADS }, (_, i) => `upload ${i} `.repeat(200));
const answers = await Promise.all(bodies.map(async body =>
    (await h3.fetch('/', { method: 'POST', body, signal })).text()));

assert.ok(answers.every((answer, i) => answer === bodies[i]), 'each gets its own body back');
assert.eq(h3.relay.ports.length, 1, 'connections');

done();
await h3.close();
