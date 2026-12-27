import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// The handler gets the value of each line. With the first one's for all of them, a client could hide
// what a proxy adds behind its own. lws keeps the headers it has no token for, as these, apart.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new Response(`${req.headers.get('x-user')} | ${req.headers.get('x-other')}`),
});

for (const [ a, b ] of [ [ 'one', 'two' ], [ 'two', 'one' ], [ '1', 'longer than the first' ] ]) {
    const answer = await rawHttp1(server.port, [
        'GET / HTTP/1.1', 'Host: x', 'Connection: close', `X-User: ${a}`, 'X-Other: other', `x-user: ${b}`, '', '',
    ].join('\r\n'));

    assert.eq(answer.split('\r\n\r\n')[1], `${a}, ${b} | other`);
}
