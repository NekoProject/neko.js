import assert from 'neko:assert';

// The headers that describe the body go away with it when a redirect turns the
// request into a GET, and stay when the body is sent again.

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

const bodyHeaders = {
    'Content-Encoding': 'x-own',
    'Content-Language': 'en',
    'Content-Location': '/own',
    'Content-Type': 'text/x-own',
};

async function send(method) {
    const r = await fetch(`http://127.0.0.1:${server.port}/`, {
        method,
        body: 'data',
        headers: { ...bodyHeaders, 'X-Own': '1' },
    });

    assert.eq(await r.text(), 'ok', `${method}: redirect followed`);
    assert.eq(seen.get('x-own'), '1', `${method}: other headers kept`);
}

try {
    await send('POST');

    for (const name of Object.keys(bodyHeaders)) {
        assert.eq(seen.get(name), null, `POST: ${name} dropped`);
    }

    await send('PUT');

    for (const [ name, value ] of Object.entries(bodyHeaders)) {
        assert.eq(seen.get(name), value, `PUT: ${name} kept`);
    }
} finally {
    await server.close();
}
