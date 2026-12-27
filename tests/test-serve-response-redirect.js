import assert from 'neko:assert';

// A handler can answer with Response.redirect() and no status.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => req.url.endsWith('/new') ? new Response('moved') : Response.redirect(new URL('/new', req.url)),
});
const url = `http://127.0.0.1:${server.port}`;

try {
    const manual = await fetch(`${url}/old`, { redirect: 'manual' });

    assert.eq(manual.status, 302, 'status');
    assert.eq(manual.headers.get('location'), `${url}/new`, 'Location');
    assert.eq(await (await fetch(`${url}/old`)).text(), 'moved', 'followed');
} finally {
    await server.close();
}
