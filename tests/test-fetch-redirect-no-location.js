import assert from 'neko:assert';

// A redirect status without a Location leads nowhere, so the response itself is
// the result. redirect: 'error' rejects by status alone.
// https://fetch.spec.whatwg.org/#http-fetch

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        await req.text();

        return new Response('body', {
            status: Number(new URL(req.url).pathname.slice(1)),
            headers: { 'x-test': 'value' },
        });
    },
});

async function rejection(promise) {
    try {
        await promise;
    } catch (e) {
        return e;
    }
}

try {
    for (const status of [ 301, 302, 303, 307, 308 ]) {
        const url = `http://127.0.0.1:${server.port}/${status}`;
        const requests = {
            GET: {},
            POST: { method: 'POST', body: 'data' },
            // Can't be sent again, but doesn't have to be.
            'POST stream': { method: 'POST', body: new Blob([ 'data' ]).stream(), duplex: 'half' },
        };

        for (const [ name, init ] of Object.entries(requests)) {
            const r = await fetch(url, init);

            assert.eq(r.status, status, `${name} ${status}: status`);
            assert.eq(r.url, url, `${name} ${status}: url`);
            assert.eq(r.headers.get('x-test'), 'value', `${name} ${status}: headers`);
            assert.eq(await r.text(), 'body', `${name} ${status}: body`);
        }

        assert.ok(await rejection(fetch(url, { redirect: 'error' })) instanceof TypeError, `error ${status}`);
    }
} finally {
    await server.close();
}
