import assert from 'neko:assert';

// Cookie and Proxy-Authorization set by the caller are credentials like
// Authorization: a redirect to another origin must not carry them there.

let seen;
const target = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => {
        seen = req.headers;

        return new Response('ok');
    },
});
const start = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response(null, { status: 302, headers: { location: `http://127.0.0.1:${target.port}/` } }),
});

try {
    const r = await fetch(`http://127.0.0.1:${start.port}/`, {
        headers: { 'Cookie': 'sid=1', 'Proxy-Authorization': 'Basic secret', 'X-Own': '1' },
    });

    assert.eq(await r.text(), 'ok', 'redirect followed');
    assert.eq(seen.get('cookie'), null, 'Cookie dropped');
    assert.eq(seen.get('proxy-authorization'), null, 'Proxy-Authorization dropped');
    assert.eq(seen.get('x-own'), '1', 'other headers kept');
} finally {
    await start.close();
    await target.close();
}
