import assert from 'neko:assert';

// A client that offers subprotocols fails the connection unless the server chooses exactly one of them.

let headers;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req, { headers });
    },
    websocket: {},
});

for (const [ offered, chosen, error ] of [
    [ 'a', undefined, 'HS: PROTOCOL missing' ],
    [ [ 'a', 'b' ], undefined, 'HS: PROTOCOL missing' ],
    [ 'a', '', 'HS: PROTOCOL missing' ],
    [ 'a', 'other', 'HS: PROTOCOL malformed' ],
    [ 'a', 'A', 'HS: PROTOCOL malformed' ],
    [ [ 'a', 'b' ], 'a,b', 'HS: PROTOCOL malformed' ],
    [ [ 'a', 'b' ], 'a, b', 'HS: PROTOCOL malformed' ],
]) {
    const name = `${offered} <- ${chosen}`;
    const events = [];

    headers = chosen === undefined ? {} : { 'Sec-WebSocket-Protocol': chosen };

    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/`, offered);

    ws.onopen = () => {
        events.push('open');
        ws.close();
    };
    ws.onerror = ({ message }) => events.push(message);

    const { code, wasClean } = await new Promise(resolve => {
        ws.onclose = resolve;
    });

    assert.deepEqual(events, [ error ], name);
    assert.eq(code, 1006, name);
    assert.eq(wasClean, false, name);
    assert.eq(ws.protocol, '', name);
}
