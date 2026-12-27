import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// A 304 is returned over HTTP/2 too, both on a fresh connection and on one that
// is reused.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: () => new Response(null, { status: 304, headers: { etag: '"1"' } }),
});

try {
    for (const connection of [ 'fresh', 'reused' ]) {
        const r = await fetch(`https://127.0.0.1:${server.port}/`, { allowInsecure: true });

        assert.eq(r.status, 304, `${connection}: status`);
        assert.eq(r.headers.get('etag'), '"1"', `${connection}: headers`);
        assert.eq(await r.text(), '', `${connection}: no body`);
    }
} finally {
    await server.close();
}
