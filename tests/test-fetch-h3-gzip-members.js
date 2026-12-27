import assert from 'neko:assert';
import { concat, gzip } from './helpers/gzip.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

// A gzip body of two members over HTTP/3.

const body = concat(await gzip('first,'), await gzip('second'));
const server = await serveH3ThroughRelay((req, { httpVersion }) => new Response(body, {
    headers: { 'content-encoding': 'gzip', 'x-http-version': httpVersion },
}));

try {
    const response = await server.fetch('/');

    assert.eq(response.headers.get('x-http-version'), '3');
    assert.eq(await response.text(), 'first,second');
} finally {
    await server.close();
}
