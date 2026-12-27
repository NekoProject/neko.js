import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// A long path or query gets to the handler whole, or the client is told that it is too long.

let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        calls++;

        return new Response(req.url);
    },
});
const request = target => rawHttp1(server.port, `GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);

for (const length of [ 2047, 2048, 2400, 15000 ]) {
    for (const start of [ '/', '/x?q=' ]) {
        const target = start.padEnd(length, 'a');
        const url = (await request(target)).split('\r\n\r\n')[1];

        assert.ok(url === `http://x${target}`, `${start}, ${length} bytes: got ${url.length - 'http://x'.length}`);
    }
}

calls = 0;

for (const start of [ '/', '/x?q=' ]) {
    assert.eq((await request(start.padEnd(17000, 'a'))).slice(0, 12), 'HTTP/1.1 414', start);
}

assert.eq(calls, 0, 'the handler is not called');
