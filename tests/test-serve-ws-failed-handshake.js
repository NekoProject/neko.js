import assert from 'neko:assert';

// The handler can take an upgrade that lws refuses afterwards. The data given for it must not turn up on
// another connection, which may get the same memory, nor must that be let in for it.

const connect = async headers => {
    const { readable, writable } = await (await neko.connect('tcp', '127.0.0.1', server.port)).opened;

    await writable.getWriter().write(new TextEncoder().encode([
        'GET / HTTP/1.1', 'Host: x', 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13',
        ...headers, '', '',
    ].join('\r\n')));

    const reader = readable.getReader();
    let answer = '';

    // An accepted one gets its data behind the headers.
    while (!answer.includes('\r\n\r\n') || (answer.startsWith('HTTP/1.1 101') && !answer.includes('data: '))) {
        const { done, value } = await reader.read();

        if (done) {
            break;
        }

        answer += new TextDecoder().decode(value);
    }

    await reader.cancel();
    await writable.abort?.().catch(() => {});

    return answer;
};

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    websocket: {
        open(ws) {
            ws.sendText(`data: ${ws.data}`);
        },
    },
    fetch(req, { server }) {
        const user = req.headers.get('x-user');

        return user && server.upgrade(req, { data: user }) ? undefined : new Response('no', { status: 401 });
    },
});
const key = 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==';

for (let round = 0; round < 10; round++) {
    for (let i = 0; i < 4; i++) {
        assert.ok(!(await connect([ 'X-User: attacker' ])).startsWith('HTTP/1.1 101'), 'no key, no WebSocket');
    }

    const refused = await connect([ key ]);
    const accepted = await connect([ key, 'X-User: other' ]);

    assert.ok(refused.startsWith('HTTP/1.1 401 '), `refused by the handler: ${refused}`);
    assert.ok(accepted.endsWith('data: other'), `gets its own data: ${accepted}`);
}

await server.close();
