import assert from 'neko:assert';

// A redirect to another origin must not carry Authorization there: the
// credentials were meant for the server the caller named. The other request
// headers still go along, as the Fetch standard says.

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
    fetch: req => {
        const url = new URL(req.url);

        if (url.pathname === '/target') {
            seen = req.headers;

            return new Response('ok');
        }

        return new Response(null, { status: 302, headers: { location: url.searchParams.get('to') } });
    },
});

const cases = {
    'another port': `http://127.0.0.1:${target.port}/`,
    'another host': `http://localhost:${start.port}/target`,
};

try {
    for (const [ name, to ] of Object.entries(cases)) {
        seen = undefined;

        const r = await fetch(`http://127.0.0.1:${start.port}/?to=${encodeURIComponent(to)}`, {
            headers: { 'Authorization': 'Bearer secret', 'X-Own': '1' },
        });

        assert.eq(await r.text(), 'ok', `${name}: redirect followed`);
        assert.eq(seen.get('authorization'), null, `${name}: Authorization dropped`);
        assert.eq(seen.get('x-own'), '1', `${name}: other headers kept`);
    }
} finally {
    await start.close();
    await target.close();
}
