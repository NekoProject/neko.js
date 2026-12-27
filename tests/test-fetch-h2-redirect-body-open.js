import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';

// Over HTTP/2 a redirect is followed, or refused, without waiting for its body
// either. The stream of the redirect is reset, so the server stops sending.

let cancelled = Promise.withResolvers();
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: req => req.url.endsWith('/end') ? new Response('ok') : new Response(new ReadableStream({
        start: controller => controller.enqueue(new Uint8Array(1)),
        cancel: () => cancelled.resolve(),
    }), { status: 302, headers: { location: '/end' } }),
});
const url = `https://127.0.0.1:${server.port}/`;
const { signal, done } = deadline(5000);

signal.addEventListener('abort', () => cancelled.reject(signal.reason));

try {
    assert.eq(await (await fetch(url, { signal, allowInsecure: true })).text(), 'ok', 'followed');
    await cancelled.promise;

    cancelled = Promise.withResolvers();

    const refused = await fetch(url, { redirect: 'error', signal, allowInsecure: true }).catch(e => e);

    assert.ok(refused instanceof TypeError, `refused with ${refused}`);
    await cancelled.promise;
} finally {
    done();
    await server.close();
}
