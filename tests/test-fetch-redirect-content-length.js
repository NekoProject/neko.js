import assert from 'neko:assert';

// A Content-Length set by the caller must not stay on the GET that a redirect
// makes of a POST: the server would wait for a body that never comes.

const target = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => new Response(`${req.method} ${req.headers.get('content-length')} ${await req.text()}`),
});

// The runtime adds its own Content-Length next to the caller's and neko.serve
// answers that with 400, so the first server is a raw one.
const start = await neko.listen('tcp', '127.0.0.1', 0);
const { readable, localPort } = await start.opened;

async function redirectOnce() {
    const { value: conn } = await readable.getReader().read();
    const { readable: input, writable } = await conn.opened;
    const reader = input.getReader();
    const decoder = new TextDecoder();
    let request = '';

    while (!request.endsWith('\r\n\r\ndata')) {
        const { value, done } = await reader.read();

        if (done) {
            break;
        }

        request += decoder.decode(value, { stream: true });
    }

    await writable.getWriter().write(new TextEncoder().encode([
        'HTTP/1.1 302 Found',
        `Location: http://127.0.0.1:${target.port}/`,
        'Content-Length: 0',
        'Connection: close',
        '\r\n',
    ].join('\r\n')));
    conn.close();
}

try {
    const [ r ] = await Promise.all([
        fetch(`http://127.0.0.1:${localPort}/`, {
            method: 'POST',
            body: 'data',
            headers: { 'Content-Length': '4' },
            signal: AbortSignal.timeout(5000),
        }),
        redirectOnce(),
    ]);

    assert.eq(await r.text(), 'GET null ', 'GET without Content-Length');
} finally {
    start.close();
    await target.close();
}
