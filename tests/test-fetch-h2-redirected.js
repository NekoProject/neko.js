import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// Response.redirected over HTTP/2.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: req => req.url.endsWith('/end') ? new Response('ok') :
        new Response(null, { status: 302, headers: { location: '/end' } }),
});

try {
    for (const [ path, redirected ] of [ [ '/start', true ], [ '/end', false ] ]) {
        const response = await fetch(`https://127.0.0.1:${server.port}${path}`, { allowInsecure: true });

        assert.eq(await response.text(), 'ok', path);
        assert.eq(response.redirected, redirected, `${path}: redirected`);
    }
} finally {
    await server.close();
}
