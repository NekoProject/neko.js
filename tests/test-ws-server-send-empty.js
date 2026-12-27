import assert from 'neko:assert';

// An empty message from the server is a message.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {
        open(ws) {
            ws.sendText('');
            ws.sendBinary(new Uint8Array(0));
            ws.sendText('end');
        },
    },
});
const ws = new WebSocket(`ws://127.0.0.1:${server.port}/`);
const received = [];

ws.binaryType = 'arraybuffer';

try {
    await new Promise(resolve => {
        ws.onmessage = event => {
            received.push(event.data.byteLength ?? event.data);

            if (event.data === 'end') {
                resolve();
            }
        };
    });
    assert.eq(received, [ '', 0, 'end' ]);
} finally {
    ws.close();
    await server.close();
}
