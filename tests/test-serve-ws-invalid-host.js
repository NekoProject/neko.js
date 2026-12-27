import assert from 'neko:assert';

// The Host header is up to the client. One that makes no valid URL must not end
// the server, least of all in a WebSocket upgrade, where nothing catches an error.

const urls = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    websocket: { message() {} },
    fetch(req, { server }) {
        urls.push(req.url);

        return server.upgrade(req) ? undefined : new Response('ok');
    },
});

async function statusLine(headers) {
    const socket = await neko.connect('tcp', '127.0.0.1', server.port);
    const { readable, writable } = await socket.opened;

    await writable.getWriter().write(new TextEncoder().encode(`GET /a HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`));

    const { value } = await readable.getReader().read();

    socket.close();

    return new TextDecoder().decode(value).split('\r\n')[0];
}

const upgrade = [
    'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
];

try {
    assert.eq(await statusLine([ 'Host: a b', ...upgrade ]), 'HTTP/1.1 101 Switching Protocols', 'upgrade');
    assert.eq(await statusLine([ 'Host: a b' ]), 'HTTP/1.1 200 OK', 'request');
    assert.eq(urls, [ 'http://a b/a', 'http://a b/a' ], 'req.url');
} finally {
    await server.close();
}
