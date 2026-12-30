import assert from 'neko:assert';

// A server that chooses an extension nobody asked for fails the connection: neither promise of the stream resolves.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req, { headers: { 'Sec-WebSocket-Extensions': 'permessage-deflate' } });
    },
    websocket: {},
});

const wss = new WebSocketStream(`ws://127.0.0.1:${server.port}/`);

for (const name of [ 'opened', 'closed' ]) {
    const error = await wss[name].then(() => assert.fail(`${name} resolved`), error => error);

    assert.ok(error instanceof WebSocketError, name);
    assert.eq(error.message, 'WebSocket error: HS: EXT: unknown ext', name);
}
