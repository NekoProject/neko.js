import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { createCoalescingProxy } from './helpers/tls-coalescing-proxy.js';

// A client that ends the TCP connection right after its request, without saying so over TLS first, still gets the
// answer. The request says itself where it ends, so nothing can be missing from it.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: () => new Response('hello'),
});
const proxy = await createCoalescingProxy(server.port, { endAfterFlush: true });
const socket = await neko.connect('tls', '127.0.0.1', proxy.port, { verifyPeer: false });
const { readable, writable } = await socket.opened;

await writable.getWriter().write(new TextEncoder().encode('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n'));

const answer = await new Response(readable).text();

socket.close();
await proxy.done;
proxy.close();
assert.ok(answer.endsWith('\r\n\r\nhello'), answer);
