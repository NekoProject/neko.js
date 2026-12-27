import assert from 'neko:assert';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

// Over HTTP/3 too, the answer to a HEAD request and a 204, 205 or 304 give a
// Response whose body is null.

const server = await serveH3ThroughRelay((req, { httpVersion }) => new Response(null, {
    status: Number(new URL(req.url).pathname.slice(1)),
    headers: { 'x-http-version': httpVersion },
}));

try {
    for (const [ method, status ] of [ [ 'HEAD', 200 ], [ 'GET', 204 ], [ 'GET', 205 ], [ 'GET', 304 ] ]) {
        const name = `${method} ${status}`;
        const response = await server.fetch(`/${status}`, { method });

        assert.eq(response.status, status, `${name}: status`);
        assert.eq(response.headers.get('x-http-version'), '3', `${name}: over HTTP/3`);
        assert.eq(response.body, null, `${name}: body`);
        assert.eq(await response.text(), '', `${name}: text()`);
        assert.eq(response.bodyUsed, false, `${name}: bodyUsed`);
    }
} finally {
    await server.close();
}
