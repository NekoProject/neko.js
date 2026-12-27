// A server that stops, as nginx does when it is reloaded, also closes the
// connections that are still in their handshake. The client's side of it may be
// done by then and the request sent, but a server processes nothing before its
// own side is done (RFC 9001 §5.7), and only until then does it close with a
// Handshake packet (RFC 9000 §10.2.3). So the request goes again, whatever its
// method.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const { signal, done } = deadline(15000);

let requests = 0;
const h3 = await serveH3ThroughRelay(async (req, { httpVersion }) => {
    requests++;

    return new Response(`HTTP/${httpVersion}, ${(await req.text()).length} bytes`);
}, { closeFirst: 'handshake' });

const r = await h3.fetch('/', { method: 'POST', body: 'x'.repeat(5000), signal });

assert.eq(await r.text(), 'HTTP/3, 5000 bytes', 'answered on a second connection, with the whole body');
assert.eq(requests, 1, 'the server got it once');

done();
await h3.close();
