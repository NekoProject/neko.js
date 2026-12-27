import assert from 'neko:assert';

// Once server.upgrade() has said yes, the client gets its WebSocket, even if the handler throws.

const logged = [];

console.error = error => logged.push(error.message);

const handlers = {
    'sync': (req, { server }) => {
        server.upgrade(req);

        throw new Error('sync');
    },
    'async': async (req, { server }) => {
        server.upgrade(req);

        throw new Error('async');
    },
    'later': async (req, { server }) => {
        server.upgrade(req);
        await new Promise(resolve => setTimeout(resolve, 10));

        throw new Error('later');
    },
};

for (const [ name, handler ] of Object.entries(handlers)) {
    logged.length = 0;

    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        websocket: {
            message(ws, data) {
                ws.sendText(`echo ${data}`);
            },
        },
        fetch: handler,
    });
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/`);

    await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = () => reject(new Error(`${name}: no connection`));
    });

    while (logged.length === 0) {
        await new Promise(resolve => setTimeout(resolve, 5));
    }

    const answer = new Promise(resolve => {
        ws.onmessage = event => resolve(event.data);
    });

    ws.send(name);
    assert.eq(await answer, `echo ${name}`);
    assert.deepEqual(logged, [ name ], `${name}: the error is logged`);

    const closed = new Promise(resolve => {
        ws.onclose = resolve;
    });

    ws.close();
    await closed;
}
