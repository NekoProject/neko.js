import assert from 'neko:assert';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

// A status above 599 over HTTP/3, from a handler that returns what fetch() gave it.

const server = await serveH3ThroughRelay((req, { httpVersion }) => {
    const response = new Response(httpVersion);

    response.status = 999;

    return response;
});

try {
    const response = await server.fetch('/');

    assert.eq(response.status, 999);
    assert.eq(await response.text(), '3', 'over HTTP/3');
} finally {
    await server.close();
}
