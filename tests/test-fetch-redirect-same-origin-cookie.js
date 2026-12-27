import assert from 'neko:assert';

// A redirect within the origin keeps Cookie and Proxy-Authorization set by the
// caller.

let seen;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => {
        if (new URL(req.url).pathname === '/target') {
            seen = req.headers;

            return new Response('ok');
        }

        return new Response(null, { status: 302, headers: { location: '/target' } });
    },
});

try {
    const r = await fetch(`http://127.0.0.1:${server.port}/`, {
        headers: { 'Cookie': 'sid=1', 'Proxy-Authorization': 'Basic secret' },
    });

    assert.eq(await r.text(), 'ok', 'redirect followed');
    assert.eq(seen.get('cookie'), 'sid=1', 'Cookie kept');
    assert.eq(seen.get('proxy-authorization'), 'Basic secret', 'Proxy-Authorization kept');
} finally {
    await server.close();
}
