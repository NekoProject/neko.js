import assert from 'neko:assert';

// A WebSocket and a WebSocketStream get through to a server that asks for Basic, with the user
// name and password of the URL. What else the caller gave goes along both times.

const requests = [];

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    websocket: {
        message(ws, message) {
            ws.sendText(message);
        },
    },
    fetch(req, { server }) {
        const authorization = req.headers.get('authorization');

        requests.push([ new URL(req.url).search, req.headers.get('x-test'), authorization ]);

        if (authorization !== `Basic ${btoa('user:password')}`) {
            return new Response('out', { status: 401, headers: { 'www-authenticate': 'Basic realm="x"' } });
        }

        server.upgrade(req, { headers: { 'sec-websocket-protocol': 'second' } });
    },
});
const url = `ws://user:password@127.0.0.1:${server.port}/?a`;
const options = { headers: { 'x-test': 'b' }, protocols: [ 'first', 'second' ] };
const expected = [ [ '?a', 'b', null ], [ '?a', 'b', `Basic ${btoa('user:password')}` ] ];

{
    const { promise, resolve } = Promise.withResolvers();
    const events = [];
    const ws = new WebSocket(url, options);

    ws.onopen = () => {
        events.push(ws.protocol);
        ws.send('hello');
    };

    ws.onmessage = event => {
        events.push(event.data);
        ws.close(1000);
    };

    ws.onerror = () => events.push('error');

    ws.onclose = event => {
        events.push(event.code, event.wasClean);
        resolve();
    };

    assert.eq(ws.readyState, WebSocket.CONNECTING);
    await promise;
    assert.eq(events, [ 'second', 'hello', 1000, true ]);
    assert.eq(requests, expected);
}

{
    requests.length = 0;

    const stream = new WebSocketStream(url, options);
    const { readable, writable } = await stream.opened;

    await writable.getWriter().write('hello');
    assert.eq((await readable.getReader().read()).value, 'hello');
    assert.eq(requests, expected);

    stream.close();
    await stream.closed;
}
