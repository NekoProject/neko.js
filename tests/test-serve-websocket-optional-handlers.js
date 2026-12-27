import assert from 'neko:assert';

// Every handler of `websocket` is optional, and none is needed to accept a client. What there is no
// handler for is dropped.

const events = [];
let closed;

const handlers = {
    open(ws) {
        events.push('open');
        ws.sendText('welcome');
    },
    message() {
        events.push('message');
    },
    close(ws, code) {
        events.push(`close ${code}`);
        closed.resolve();
    },
    error() {},
};

for (const names of [ [ 'open' ], [ 'close' ], [ 'error' ], [], Object.keys(handlers) ]) {
    events.length = 0;
    closed = Promise.withResolvers();

    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        websocket: Object.fromEntries(names.map(name => [ name, handlers[name] ])),
        fetch(req, { server }) {
            server.upgrade(req);
        },
    });
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/`);
    const messages = [];

    ws.onmessage = event => {
        messages.push(event.data);
    };

    await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = () => reject(new Error(`no connection with { ${names} }`));
    });

    if (names.includes('open')) {
        // What comes after close() is dropped.
        await new Promise(resolve => ws.addEventListener('message', resolve));
    }

    const code = new Promise(resolve => {
        ws.onclose = event => resolve(event.code);
    });

    ws.send('text');
    ws.send(new Uint8Array(100000));
    ws.close(1000);

    assert.eq(await code, 1000, `the connection closes as asked, with { ${names} }`);

    if (names.includes('close')) {
        await closed.promise;
    }

    assert.deepEqual(messages, names.includes('open') ? [ 'welcome' ] : [], `messages with { ${names} }`);
    assert.deepEqual(events, [ 'open', 'message', 'message', 'close 1000' ]
        .filter(event => names.includes(event.split(' ')[0])), `events with { ${names} }`);
}
