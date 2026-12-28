// Fixture for test-xhr-credentials-set-after-open.js, a process of its own for the cookie jar.

import assert from 'neko:assert';

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const url = new URL(req.url);

        if (url.pathname === '/redirect') {
            return new Response(null, { status: 302, headers: { location: '/' } });
        }

        const cookie = url.searchParams.get('set');

        return new Response(req.headers.get('cookie') ?? 'none', cookie ? { headers: { 'set-cookie': cookie } } : {});
    },
});
const base = `http://127.0.0.1:${server.port}`;

function request(path, before, after) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        xhr.withCredentials = before;
        xhr.open('GET', base + path);
        xhr.withCredentials = after;
        xhr.onload = () => resolve(xhr.responseText);
        xhr.onerror = () => reject(new Error(`${path} failed`));
        xhr.send();
    });
}

try {
    await fetch(`${base}/?set=probe=1`, { credentials: 'include' });

    for (const path of [ '/', '/redirect' ]) {
        assert.eq(await request(path, false, true), 'probe=1', `${path}: turned on`);
        assert.eq(await request(path, true, false), 'none', `${path}: turned off`);
        assert.eq(await request(path, true, true), 'probe=1', `${path}: on all along`);
        assert.eq(await request(path, false, false), 'none', `${path}: off all along`);
    }

    await request('/?set=probe=2', true, false);
    assert.eq(await request('/', true, true), 'probe=1', 'the cookie of a response is ignored when turned off');

    await request('/?set=probe=3', false, true);
    assert.eq(await request('/', true, true), 'probe=3', 'the cookie of a response is kept when turned on');
} finally {
    await server.close();
}
