import assert from 'neko:assert';

const server = neko.serve({
    port: 0,
    fetch(req, { server }) {
        server.upgrade(req, { data: [ req.headers.get('x-a'), req.headers.get('x-b') ] });
    },
    websocket: {
        open(ws) {
            ws.sendText(JSON.stringify(ws.data));
        },
    },
});

const params = new URLSearchParams({ 'x-a': '1', 'x-b': '2' });

for (const [ name, headers ] of [
    [ 'array', [ ...params ] ],
    [ 'URLSearchParams', params ],
    [ 'entries()', params.entries() ],
    [ 'Map', new Map(params) ],
    [ 'object that is not iterable', { ...Object.fromEntries(params), [Symbol.iterator]: undefined } ],
]) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, { headers });

    ws.onmessage = event => resolve(event.data);
    ws.onerror = () => reject(new Error(`${name}: the connection failed`));
    assert.eq(await promise, '["1","2"]', name);
    ws.close();
}

for (const headers of [ params.keys(), 'x-a' ]) {
    assert.throws(() => new WebSocket(`ws://127.0.0.1:${server.port}`, { headers }), TypeError);
}

await server.close();
