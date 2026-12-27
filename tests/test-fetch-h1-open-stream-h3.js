// Requests made while the connection to an HTTP/1.1 server is busy, here with a
// response that never ends, open more of them. If the server has advertised
// HTTP/3 meanwhile, they go over HTTP/3.
import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { withWatchdog } from './helpers/delayed-h1-server.js';

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'http/1.1' ] },
    http3: true,
    fetch: (req, info) => {
        const body = req.url.endsWith('/stream')
            ? new ReadableStream({ start: c => c.enqueue(new TextEncoder().encode(info.httpVersion)) })
            : info.httpVersion;

        return new Response(body, { headers: { 'alt-svc': `h3=":${server.port}"; ma=86400` } });
    },
});
const base = `https://127.0.0.1:${server.port}`;
const ac = new AbortController();

try {
    const stream = await withWatchdog(fetch(`${base}/stream`, { allowInsecure: true, signal: ac.signal }), 'stream');
    const reader = stream.body.getReader();

    assert.eq(new TextDecoder().decode((await reader.read()).value), '1.1', 'the stream is on HTTP/1.1');

    const others = Array.from({ length: 20 }, () => fetch(`${base}/`, { allowInsecure: true }).then(r => r.text()));
    const versions = await withWatchdog(Promise.all(others), 'others');

    assert.eq(versions.join(','), Array(20).fill('3').join(','), 'the others are answered over HTTP/3');

    ac.abort();
    await reader.read().catch(() => {});
} finally {
    await server.close();
}
