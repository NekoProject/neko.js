import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// Over HTTP/1.1 Node takes only the methods it knows, spelled as they are. Any other is a 400, and what
// follows it on the connection is not looked at.

let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch() {
        calls++;

        return new Response();
    },
});

for (const method of [ 'FOO', 'TRACK', 'GETX', 'PROPFIN', 'patch', 'get', 'propfind', 'A/B', '' ]) {
    const request = `${method} / HTTP/1.1\r\nHost: x\r\n\r\n`;
    const answer = await rawHttp1(server.port, request + request.replace(method, 'GET'));

    assert.ok(answer.startsWith('HTTP/1.1 400 '), `'${method}': ${answer.split('\r\n')[0]}`);
    assert.eq(answer.split('HTTP/1.1 ').length, 2, `'${method}' gets one answer`);
}

assert.eq(calls, 0, 'the handler gets none of them');
