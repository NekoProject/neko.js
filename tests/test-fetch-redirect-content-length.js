import assert from 'neko:assert';

// A Content-Length set by the caller must not stay on the GET that a redirect
// makes of a POST: the server would wait for a body that never comes.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        if (req.method === 'POST') {
            return new Response(null, { status: 302, headers: { location: '/' } });
        }

        return new Response(`${req.method} ${req.headers.get('content-length')} ${await req.text()}`);
    },
});

try {
    const r = await fetch(`http://127.0.0.1:${server.port}/`, {
        method: 'POST',
        body: 'data',
        headers: { 'Content-Length': '4' },
        signal: AbortSignal.timeout(5000),
    });

    assert.eq(await r.text(), 'GET null ', 'GET without Content-Length');
} finally {
    await server.close();
}
