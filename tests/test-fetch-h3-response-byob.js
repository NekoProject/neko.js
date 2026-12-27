import assert from 'neko:assert';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { readByob } from './helpers/read-byob.js';

// Bodies over HTTP/3 can be read into a buffer of the reader as well, on both sides.

const server = await serveH3ThroughRelay(async (req, { httpVersion }) => new Response(await readByob(req.body, 4), {
    headers: { 'x-http-version': httpVersion },
}));

try {
    const response = await server.fetch('/', { method: 'POST', body: new Blob([ 'hello world' ]).stream(), duplex: 'half' });

    assert.eq(response.headers.get('x-http-version'), '3');
    assert.eq(await readByob(response.body, 4), 'hello world');
} finally {
    await server.close();
}
