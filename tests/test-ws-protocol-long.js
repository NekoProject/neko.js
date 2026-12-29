import assert from 'neko:assert';

// The client reports the subprotocol whatever its length.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req, { headers: { 'Sec-WebSocket-Protocol': req.headers.get('sec-websocket-protocol') } });
    },
    websocket: {},
});

for (const length of [ 255, 256, 257, 3000 ]) {
    const name = 'a'.repeat(length);
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/`, name);

    await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = ({ message }) => reject(new Error(`${length}: ${message}`));
    });
    assert.eq(ws.protocol, name);
    ws.close();
}
