import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// A server that offers HTTP/2 still takes WebSockets: a client asks for HTTP/1.1 on the connection it
// opens for one.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    websocket: { message() {} },
    fetch(req, { server }) {
        server.upgrade(req);
    },
});
const connection = await neko.connect('tls', '127.0.0.1', server.port, { alpn: [ 'http/1.1' ], verifyPeer: false });
const { readable, writable } = await connection.opened;

await writable.getWriter().write(new TextEncoder().encode([
    'GET / HTTP/1.1', `Host: 127.0.0.1:${server.port}`, 'Connection: Upgrade', 'Upgrade: websocket',
    'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '', '',
].join('\r\n')));

const { value } = await readable.getReader().read();
const answer = new TextDecoder().decode(value);

assert.ok(answer.startsWith('HTTP/1.1 101 '), answer.split('\r\n')[0]);
assert.ok(answer.includes('s3pPLMBiTxaQ9kYGzzhZRbK+xOo='), 'the server accepts the key');
connection.close();
