import assert from 'neko:assert';

// A ReadableStream body can't be sent a second time, so a redirect fails the
// request instead of sending an empty body on. Only 303 is followed: it asks
// for a GET whatever the body was.

const seen = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        const url = new URL(req.url);

        if (url.pathname === '/target') {
            seen.push([ req.method, req.headers.get('content-length'), req.headers.get('transfer-encoding') ]);

            return new Response('ok');
        }

        await req.text();

        return new Response(null, { status: Number(url.pathname.slice(1)), headers: { location: '/target' } });
    },
});

async function rejection(promise) {
    try {
        await promise;
    } catch (e) {
        return e;
    }
}

const send = (method, status) => fetch(`http://127.0.0.1:${server.port}/${status}`, {
    method,
    body: new Blob([ 'data' ]).stream(),
    duplex: 'half',
});

try {
    for (const method of [ 'POST', 'PUT' ]) {
        for (const status of [ 301, 302, 307, 308 ]) {
            const error = await rejection(send(method, status));

            assert.ok(error instanceof TypeError, `${method} ${status} fails`);
            assert.ok(error.message.includes('ReadableStream'), `${method} ${status} says why`);
        }

        assert.eq(seen, [], `${method}: redirect target never requested`);

        const r = await send(method, 303);

        assert.eq(await r.text(), 'ok', `${method} 303: redirect followed`);
        assert.eq(seen.splice(0), [ [ 'GET', null, null ] ], `${method} 303: GET without a body`);
    }
} finally {
    await server.close();
}
