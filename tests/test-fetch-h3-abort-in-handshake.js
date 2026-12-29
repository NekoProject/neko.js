// A request that is aborted while its HTTP/3 connection is being made is not sent at all,
// and the next one goes over HTTP/3. An abort used to be taken for a failure of HTTP/3:
// the request went to the server over TCP.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const { signal, done } = deadline(15000);
const h3 = await serveH3ThroughRelay((_, { httpVersion }) => new Response(httpVersion));
const ac = new AbortController();

h3.relay.holdToServer = true;

const aborted = h3.fetch('/', { signal: ac.signal }).catch(e => e);

while (!h3.relay.ports.length) {
    signal.throwIfAborted();
    await new Promise(r => setTimeout(r, 10));
}

ac.abort();
assert.eq((await aborted).name, 'AbortError');
h3.relay.holdToServer = false;
// Time for the request to go over TCP, if it does.
await new Promise(r => setTimeout(r, 300));

assert.eq(await (await h3.fetch('/', { signal })).text(), '3', 'the next request');
assert.eq(h3.relay.overTcp, 0, 'requests over TCP');

done();
await h3.close();
