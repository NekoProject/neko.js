import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// A handler that throws in a WebSocket upgrade refuses that client, with a 500 as for any other
// request. The server goes on.

const logged = [];

console.error = error => logged.push(error.message);

const handlers = {
    'sync': () => {
        throw new Error('sync');
    },
    'async': async () => {
        throw new Error('async');
    },
    'later': async () => {
        await new Promise(resolve => setTimeout(resolve, 10));

        throw new Error('later');
    },
};
const upgrade = [
    'GET / HTTP/1.1', 'Host: x', 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13',
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '',
    'GET / HTTP/1.1', 'Host: x', 'Connection: close', '', '',
].join('\r\n');

for (const [ name, handler ] of Object.entries(handlers)) {
    logged.length = 0;

    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        websocket: { message() {} },
        fetch: req => req.headers.has('upgrade') ? handler() : new Response('next'),
    });
    const answers = await rawHttp1(server.port, upgrade);

    assert.eq(answers.match(/HTTP\/1.1 .*/g), [ 'HTTP/1.1 500 Internal Server Error', 'HTTP/1.1 200 OK' ], name);
    assert.deepEqual(logged, [ name ], `${name}: the error is logged`);
    assert.ok(answers.endsWith('next'), `${name}: the connection goes on`);
}
