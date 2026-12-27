import assert from 'neko:assert';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

// Response.redirected over HTTP/3.

const server = await serveH3ThroughRelay((req, { httpVersion }) => req.url.endsWith('/end') ? new Response(httpVersion) :
    new Response(null, { status: 302, headers: { location: '/end' } }));

try {
    for (const [ path, redirected ] of [ [ '/start', true ], [ '/end', false ] ]) {
        const response = await server.fetch(path);

        assert.eq(await response.text(), '3', `${path}: over HTTP/3`);
        assert.eq(response.redirected, redirected, `${path}: redirected`);
    }
} finally {
    await server.close();
}
