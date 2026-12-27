// A client may be out of reach as its answer is sent. Over TCP the system goes on
// sending it. Over HTTP/3 that is up to the connection, which has to stay for it,
// though it has no request left: only the idle timeout ends it, after 30 s.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const SILENT_MS = 12000;

const { signal, done } = deadline(28000);
const requests = [];
const h3 = await serveH3ThroughRelay(async (req, { httpVersion }) => {
    requests.push(httpVersion);
    await req.text();
    // the client has the acknowledgement of its request by then
    await new Promise(r => setTimeout(r, 500));
    h3.relay.holdToClient = h3.relay.holdToServer = true;
    setTimeout(() => (h3.relay.holdToClient = h3.relay.holdToServer = false), SILENT_MS);

    return new Response('answer');
});

// not a GET, which the client would send again on another connection
const r = await h3.fetch('/', { method: 'POST', body: 'x', signal });

assert.eq(await r.text(), 'answer');
assert.eq(requests, [ '3' ], 'one request, over HTTP/3');

done();
await h3.close();
