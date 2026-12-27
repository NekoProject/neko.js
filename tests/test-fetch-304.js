import assert from 'neko:assert';

// 304 is not a redirect: a caller that validates its own cache needs to see it.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => req.headers.get('if-none-match') === '"1"'
        ? new Response(null, { status: 304, headers: { etag: '"1"' } })
        : new Response('content', { headers: { etag: '"1"' } }),
});

const url = `http://127.0.0.1:${server.port}/`;

try {
    for (const redirect of [ 'follow', 'error', 'manual' ]) {
        const r = await fetch(url, { redirect, headers: { 'if-none-match': '"1"' } });

        assert.eq(r.status, 304, `${redirect}: status`);
        assert.eq(r.url, url, `${redirect}: url`);
        assert.eq(r.headers.get('etag'), '"1"', `${redirect}: headers`);
        assert.eq(await r.text(), '', `${redirect}: no body`);
    }
} finally {
    await server.close();
}
