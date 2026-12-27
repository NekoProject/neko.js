import assert from 'neko:assert';

// A redirect within the origin keeps Authorization, whether Location is
// relative or absolute.

let seen;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => {
        const url = new URL(req.url);

        if (url.pathname === '/target') {
            seen = req.headers;

            return new Response('ok');
        }

        return new Response(null, { status: 302, headers: { location: url.searchParams.get('to') } });
    },
});
const origin = `http://127.0.0.1:${server.port}`;

try {
    for (const to of [ '/target', `${origin}/target` ]) {
        seen = undefined;

        const r = await fetch(`${origin}/?to=${encodeURIComponent(to)}`, {
            headers: { 'Authorization': 'Bearer secret' },
        });

        assert.eq(await r.text(), 'ok', `${to}: redirect followed`);
        assert.eq(seen.get('authorization'), 'Bearer secret', `${to}: Authorization kept`);
    }
} finally {
    await server.close();
}
