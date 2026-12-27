import assert from 'neko:assert';

// The handler gets the same context for a WebSocket upgrade as for any other request.

const contexts = [];

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    websocket: { message() {} },
    fetch(req, context) {
        contexts.push(context);

        return context.server.upgrade(req) ? undefined : new Response('ok');
    },
});

await (await fetch(`http://127.0.0.1:${server.port}/`)).text();

const ws = new WebSocket(`ws://127.0.0.1:${server.port}/`);

await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('no connection'));
});
ws.close();

for (const context of contexts) {
    assert.deepEqual(Object.keys(context).sort(), [ 'httpVersion', 'remoteAddress', 'server' ]);
    assert.eq(context.httpVersion, '1.1');
    assert.eq(context.remoteAddress, '127.0.0.1');
    assert.ok(context.server === server, 'the server');
}

assert.eq(contexts.length, 2, 'one request and one upgrade');
