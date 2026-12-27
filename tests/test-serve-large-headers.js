import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// Response headers can have any size, as with Node.

const { signal, done } = deadline(5000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const [ , kind, size ] = new URL(req.url).pathname.split('/');
        const headers = { 'x-first': 'a'.repeat(size), 'x-second': 'b'.repeat(size) };

        return new Response(kind === 'streaming' ? new Blob([ 'ok' ]).stream() : 'ok', { headers });
    },
});

for (const kind of [ 'buffered', 'streaming' ]) {
    for (const size of [ 9000, 300000 ]) {
        const request = `GET /${kind}/${size} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`;
        const [ head, body ] = (await rawHttp1(server.port, request, signal)).split('\r\n\r\n');

        assert.ok(head.startsWith('HTTP/1.1 200 OK\r\n'), `${kind}, ${size}`);
        assert.ok(head.includes(`\r\nx-first: ${'a'.repeat(size)}\r\nx-second: ${'b'.repeat(size)}`), `${kind}, ${size}`);
        assert.eq(body, kind === 'streaming' ? '2\r\nok\r\n0' : 'ok', `body, ${kind}, ${size}`);
    }
}

done();
