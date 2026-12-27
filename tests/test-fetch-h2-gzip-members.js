import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { concat, gzip } from './helpers/gzip.js';

// A gzip body of two members over HTTP/2.

const body = concat(await gzip('first,'), await gzip('second'));
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: () => new Response(body, { headers: { 'content-encoding': 'gzip' } }),
});

try {
    const response = await fetch(`https://127.0.0.1:${server.port}/`, { allowInsecure: true });

    assert.eq(await response.text(), 'first,second');
} finally {
    await server.close();
}
