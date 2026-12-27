import assert from 'neko:assert';

// Text goes out as UTF-8, so U+FFFD takes the place of a surrogate without its other half: a peer
// has to fail the connection over anything else.

const { promise, resolve } = Promise.withResolvers();
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {
        open(ws) {
            ws.sendText('\ud800a\udc00\ud83d\ude00\ud7ff\ue000');
        },
        message(_ws, data) {
            resolve(data);
        },
    },
});
const expected = '\ufffda\ufffd\ud83d\ude00\ud7ff\ue000';
const ws = new WebSocket(`ws://127.0.0.1:${server.port}/`);

try {
    const event = await new Promise(resolve => ws.addEventListener('message', resolve));

    assert.eq(event.data, expected, 'from the server');
    ws.send('\ud800a\udc00\ud83d\ude00\ud7ff\ue000');
    assert.eq(await promise, expected, 'from the client');
} finally {
    ws.close();
    await server.close();
}
