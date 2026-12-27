import assert from 'neko:assert';

// Which redirects turn the request into a GET without a body: 301 and 302 only
// for POST, 303 for everything but GET and HEAD, 307 and 308 never.
// https://fetch.spec.whatwg.org/#http-redirect-fetch

const seen = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        const url = new URL(req.url);

        if (url.pathname === '/target') {
            // The body of a GET is not exposed, only its length.
            seen.push(`${req.method} ${req.headers.get('content-length')} ${await req.text()}`);

            return new Response('ok');
        }

        return new Response(null, { status: Number(url.pathname.slice(1)), headers: { location: '/target' } });
    },
});

const becomesGet = {
    POST: [ 301, 302, 303 ],
    PUT: [ 303 ],
    PATCH: [ 303 ],
    DELETE: [ 303 ],
};

try {
    for (const [ method, statuses ] of Object.entries(becomesGet)) {
        for (const status of [ 301, 302, 303, 307, 308 ]) {
            seen.length = 0;

            const r = await fetch(`http://127.0.0.1:${server.port}/${status}`, { method, body: 'data' });

            assert.eq(await r.text(), 'ok', `${method} ${status}: redirect followed`);
            assert.eq(seen, [ statuses.includes(status) ? 'GET null ' : `${method} 4 data` ], `${method} ${status}`);
        }
    }

    for (const status of [ 301, 302, 303, 307, 308 ]) {
        seen.length = 0;

        const r = await fetch(`http://127.0.0.1:${server.port}/${status}`, { method: 'HEAD' });

        await r.text();
        assert.eq(seen, [ 'HEAD null ' ], `HEAD ${status}`);
    }
} finally {
    await server.close();
}
