import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// The Host is up to the client. With one that makes no URL there is no Request to give the handler, and
// one that would be more than the host in it could make another path of that of the request.

const urls = [];

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        urls.push(req.url);

        return new Response('ok');
    },
});

for (const host of [ 'a b', 'x:99999', '[::1', 'user@x', 'x\\admin?', 'x/admin', 'x?', 'x#' ]) {
    for (const [ line, body ] of [ [ 'GET /a', '' ], [ 'POST /a', '3\r\none\r\n0\r\n\r\n' ] ]) {
        const framing = body ? 'Transfer-Encoding: chunked\r\n' : '';
        const answers = await rawHttp1(server.port,
            `${line} HTTP/1.1\r\nHost: ${host}\r\n${framing}\r\n${body}` +
            'GET /next HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');

        assert.deepEqual(answers.match(/HTTP\/1.1 .*/g), [ 'HTTP/1.1 400 Bad Request', 'HTTP/1.1 200 OK' ],
            `${line}, Host: ${host}, and another request behind it`);
    }
}

assert.deepEqual(urls, Array(16).fill('http://x/next'), 'the handler is not called');
