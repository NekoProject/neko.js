// Without a body the caller's Content-Length is ignored. POST, PUT and PATCH say
// that they have none, or some servers answer 411; other methods don't. As in Node.
import assert from 'neko:assert';

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new Response(String(req.headers.get('content-length'))),
});

const expected = { GET: 'null', DELETE: 'null', OPTIONS: 'null', POST: '0', PUT: '0', PATCH: '0' };

try {
    for (const [ method, length ] of Object.entries(expected)) {
        for (const headers of [ {}, { 'content-length': '0' }, { 'content-length': '5' } ]) {
            const r = await fetch(`http://127.0.0.1:${server.port}/`, {
                method,
                headers,
                signal: AbortSignal.timeout(5000),
            });

            assert.eq(await r.text(), length, `${method} ${JSON.stringify(headers)}`);
        }
    }
} finally {
    await server.close();
}
