import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// A handler that throws in a WebSocket upgrade refuses that client, with a 500 as for any other
// request if it is in time. The server goes on.

const logged = [];

console.error = error => logged.push(error.message);

const handlers = {
    'sync': () => {
        throw new Error('sync');
    },
    'async': async () => {
        throw new Error('async');
    },
    'too late to answer': async () => {
        await new Promise(resolve => setTimeout(resolve, 10));

        throw new Error('too late to answer');
    },
};
const upgrade = [
    'GET / HTTP/1.1', 'Host: x', 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13',
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '', '',
].join('\r\n');

for (const [ name, handler ] of Object.entries(handlers)) {
    logged.length = 0;

    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        websocket: { message() {} },
        fetch: req => req.headers.has('upgrade') ? handler() : new Response('next'),
    });
    const [ statusLine ] = (await rawHttp1(server.port, upgrade)).split('\r\n');

    while (logged.length === 0) {
        await new Promise(resolve => setTimeout(resolve, 5));
    }

    assert.eq(statusLine, name === 'too late to answer' ? '' : 'HTTP/1.1 500 Internal Server Error', name);
    assert.deepEqual(logged, [ name ], `${name}: the error is logged`);
    assert.eq(await (await fetch(`http://127.0.0.1:${server.port}/`)).text(), 'next', `${name}: the server goes on`);
}
