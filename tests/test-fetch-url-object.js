import assert from 'neko:assert';

// Anything but a Request is converted to a string, a URL object above all.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new Response(new URL(req.url).pathname),
});

const base = `http://127.0.0.1:${server.port}`;

async function rejection(promise) {
    try {
        await promise;
    } catch (e) {
        return e;
    }
}

try {
    const http = await fetch(new URL('/url', base));

    assert.eq(await http.text(), '/url', 'http: URL object');
    assert.eq(http.url, `${base}/url`, 'http: URL object: response.url');

    const data = await fetch(new URL('data:,x'));

    assert.eq(await data.text(), 'x', 'data: URL object');

    const file = await fetch(new URL('./fixtures/hello.txt', import.meta.url));

    assert.ok((await file.text()).includes('neko.js'), 'file: URL object');

    let conversions = 0;
    const custom = await fetch({
        url: `${base}/not-a-request`,
        toString: () => `${base}/${++conversions}`,
    });

    assert.eq(await custom.text(), '/1', 'any other object is converted, once');

    assert.eq(await (await fetch(new Request(new URL('/request', base)))).text(), '/request', 'Request');

    assert.ok(await rejection(fetch()) instanceof TypeError, 'no argument');
    assert.ok(await rejection(fetch({ toString: () => { throw new RangeError(); } })) instanceof RangeError,
        'an error from toString() rejects the promise');
} finally {
    await server.close();
}
