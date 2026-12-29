import assert from 'neko:assert';

// Offering subprotocols and getting none fails the connection: neither promise of the stream resolves.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {},
});

const wss = new WebSocketStream(`ws://127.0.0.1:${server.port}/`, { protocols: [ 'a', 'b' ] });

for (const name of [ 'opened', 'closed' ]) {
    const error = await wss[name].then(() => assert.fail(`${name} resolved`), error => error);

    assert.ok(error instanceof WebSocketError, name);
    assert.eq(error.message, 'WebSocket error: HS: PROTOCOL missing', name);
}
