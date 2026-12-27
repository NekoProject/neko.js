import assert from 'neko:assert';

// Nobody reads the body of a redirect that is followed, so it does not matter that
// it is not what its Content-Encoding says.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new URL(req.url).pathname === '/target' ? new Response('ok') :
        new Response('moved', { status: 302, headers: { location: '/target', 'content-encoding': 'gzip' } }),
});
const url = `http://127.0.0.1:${server.port}/`;

try {
    assert.eq(await (await fetch(url)).text(), 'ok');

    const response = await fetch(url, { redirect: 'manual' });
    const error = await response.text().then(() => null, e => e);

    assert.ok(error instanceof TypeError, 'the caller who reads it gets the error');
} finally {
    await server.close();
}
