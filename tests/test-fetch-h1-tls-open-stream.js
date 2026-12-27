// Over TLS, requests made while the first one to a server sets up its
// connection wait for it, to share it if the server speaks HTTP/2. When it turns
// out to be HTTP/1.1 they must get connections of their own: here the first
// response never ends.
import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { withWatchdog } from './helpers/delayed-h1-server.js';

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'http/1.1' ] },
    fetch: req => {
        const { pathname } = new URL(req.url);

        if (pathname === '/stream') {
            return new Response(new ReadableStream({ start: c => c.enqueue(new TextEncoder().encode('data: 1\n\n')) }));
        }

        return new Response(`ok ${pathname}`);
    },
});
const base = `https://127.0.0.1:${server.port}`;
const ac = new AbortController();
const stream = fetch(`${base}/stream`, { allowInsecure: true, signal: ac.signal });
const paths = Array.from({ length: 10 }, (_, i) => `/r${i}`);
const others = Promise.all(paths.map(p => fetch(base + p, { allowInsecure: true }).then(r => r.text())));

try {
    const reader = (await withWatchdog(stream, 'stream')).body.getReader();

    await reader.read();
    assert.eq((await withWatchdog(others, 'others')).join(','), paths.map(p => `ok ${p}`).join(','), 'all are answered');

    ac.abort();
    await reader.read().catch(() => {});
} finally {
    await server.close();
}
