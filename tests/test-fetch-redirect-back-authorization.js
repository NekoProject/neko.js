import assert from 'neko:assert';

// Once a redirect has left the origin, Authorization stays off even if a later
// redirect comes back: the other origin chose that URL, not the caller.

let seen;
const other = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response(null, { status: 302, headers: { location: `${origin}/target` } }),
});
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => {
        if (new URL(req.url).pathname === '/target') {
            seen = req.headers;

            return new Response('ok');
        }

        return new Response(null, { status: 302, headers: { location: `http://127.0.0.1:${other.port}/` } });
    },
});
const origin = `http://127.0.0.1:${server.port}`;

try {
    const r = await fetch(`${origin}/`, {
        headers: { 'Authorization': 'Bearer secret', 'X-Own': '1' },
    });

    assert.eq(await r.text(), 'ok', 'redirects followed');
    assert.eq(seen.get('authorization'), null, 'Authorization not restored');
    assert.eq(seen.get('x-own'), '1', 'other headers kept');
} finally {
    await server.close();
    await other.close();
}
