import assert from 'neko:assert';

// Only 301, 302, 303, 307 and 308 are redirects. Any other 3xx is an ordinary
// response, even with a Location.
// https://fetch.spec.whatwg.org/#redirect-status

const seen = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => {
        const { pathname } = new URL(req.url);

        seen.push(pathname);

        if (pathname === '/target') {
            return new Response('followed');
        }

        return new Response(null, { status: Number(pathname.slice(1)), headers: { location: '/target' } });
    },
});

try {
    for (const status of [ 300, 304, 305, 306, 399 ]) {
        for (const redirect of [ 'follow', 'error' ]) {
            const r = await fetch(`http://127.0.0.1:${server.port}/${status}`, { redirect });

            await r.arrayBuffer();

            assert.eq(r.status, status, `${redirect} ${status}: status`);
            assert.eq(r.headers.get('location'), '/target', `${redirect} ${status}: location`);
            assert.eq(seen.splice(0), [ `/${status}` ], `${redirect} ${status}: target never requested`);
        }
    }
} finally {
    await server.close();
}
