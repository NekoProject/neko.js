import assert from 'neko:assert';

// fetch() and clone() hand a Request's body over as a stream. The bytes behind
// it are still known, so a redirect can send them again.

const seen = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        if (new URL(req.url).pathname === '/target') {
            seen.push(`${req.method} ${await req.text()}`);

            return new Response('ok');
        }

        return new Response(null, { status: 307, headers: { location: '/target' } });
    },
});

const create = () => new Request(`http://127.0.0.1:${server.port}/`, { method: 'POST', body: 'data' });
const cloned = create();
const requests = {
    'Request': create(),
    'Request from a Request': new Request(create(), { headers: { 'X-Own': '1' } }),
    'clone': cloned.clone(),
    'cloned Request': cloned,
};

try {
    for (const [ name, request ] of Object.entries(requests)) {
        const r = await fetch(request);

        assert.eq(await r.text(), 'ok', `${name}: redirect followed`);
        assert.eq(seen.splice(0), [ 'POST data' ], `${name}: body sent again`);
    }
} finally {
    await server.close();
}
