import assert from 'neko:assert';

// The client asks for no extensions, so it fails the connection if the server chooses one.

let headers;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        assert.eq(req.headers.get('sec-websocket-extensions'), null);
        server.upgrade(req, { headers });
    },
    websocket: {},
});

for (const [ offered, chosen ] of [
    [ undefined, { 'Sec-WebSocket-Extensions': 'foo' } ],
    [ undefined, { 'Sec-WebSocket-Extensions': 'permessage-deflate' } ],
    [ undefined, { 'Sec-WebSocket-Extensions': `foo; bar=${'x'.repeat(300)}` } ],
    [ 'a', { 'Sec-WebSocket-Protocol': 'a', 'Sec-WebSocket-Extensions': 'foo' } ],
]) {
    const name = JSON.stringify(chosen);
    const events = [];

    headers = chosen;

    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/`, offered);

    ws.onopen = () => {
        events.push('open');
        ws.close();
    };
    ws.onerror = ({ message }) => events.push(message);

    const { code, wasClean } = await new Promise(resolve => {
        ws.onclose = resolve;
    });

    assert.deepEqual(events, [ 'HS: EXT: unknown ext' ], name);
    assert.eq(code, 1006, name);
    assert.eq(wasClean, false, name);
    assert.eq(ws.extensions, '', name);
}
