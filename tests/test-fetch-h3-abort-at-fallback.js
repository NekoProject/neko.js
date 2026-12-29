// A request that is aborted at the moment fetch() goes on over TCP, as HTTP/3 has not answered
// for 2 seconds, is not sent. The fallback used to undo the abort.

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

const start = performance.now();

await new Promise(r => setTimeout(r, 1000));

// Nothing else runs until the 2 seconds are over, so the fallback is due right after abort().
while (performance.now() - start < 2200) {
    // wait
}

ac.abort();
assert.eq((await aborted).name, 'AbortError');
// Time for the request to go over TCP, if it does.
await new Promise(r => setTimeout(r, 300));
assert.eq(h3.relay.overTcp, 0, 'requests over TCP');
assert.eq(await (await h3.fetch('/', { signal })).text(), 'ok', 'the next request goes over TCP');

done();
await h3.close();
