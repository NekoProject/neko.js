import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// server.upgrade() is for WebSockets. A request to upgrade to something else is one like any other, and
// the header is ignored. Above all with h2c: on that connection a client could send any request past a
// proxy that has let this one through.

const { signal, done } = deadline(5000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    websocket: {},
    fetch: async (req, { server }) =>
        new Response(`${server.upgrade(req)} ${req.headers.get('upgrade')} ${await req.text()}|`),
});

const settings = 'HTTP2-Settings: AAMAAABkAAQCAAAAAAIAAAAA\r\n';

for (const [ protocol, headers ] of [ [ 'h2c', settings ], [ 'foo', '' ], [ 'TLS/1.2, HTTP/1.1', '' ] ]) {
    const answers = await rawHttp1(server.port,
        `GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: ${protocol}\r\n${headers}\r\n` +
        'GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n', signal);

    assert.eq(answers.match(/(?:HTTP\/1.1 ...|(?:true|false) .*?\|)/g),
        [ 'HTTP/1.1 200', `false ${protocol} |`, 'HTTP/1.1 200', 'false null |' ]);
}

// Nor can one with a body be upgraded, which would be read as the new protocol.
const answer = await rawHttp1(server.port,
    'POST / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\n' +
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nContent-Length: 4\r\n\r\nbody' +
    'GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n', signal);

assert.ok(answer.includes('false websocket body|'), answer);
done();
