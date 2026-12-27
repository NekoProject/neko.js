import assert from 'neko:assert';
import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

// Over HTTP/3 a redirect is followed, or refused, without waiting for its body
// either.

const versions = [];
const server = await serveH3ThroughRelay((req, { httpVersion }) => {
    versions.push(httpVersion);

    return req.url.endsWith('/end') ? new Response('ok') : new Response(new ReadableStream({
        start: controller => controller.enqueue(new Uint8Array(1)),
    }), { status: 302, headers: { location: '/end' } });
});
const { signal, done } = deadline(5000);

try {
    assert.eq(await (await server.fetch('/', { signal })).text(), 'ok', 'followed');

    const refused = await server.fetch('/', { redirect: 'error', signal }).catch(e => e);

    assert.ok(refused instanceof TypeError, `refused with ${refused}`);
    assert.eq(versions, [ '3', '3', '3' ], 'over HTTP/3');
} finally {
    done();
    await server.close();
}
