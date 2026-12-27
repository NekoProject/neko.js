import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => new Response(`${req.method} ${JSON.stringify(await req.text())}`),
});

for (const method of [ 'PROPFIND', 'TRACE' ]) {
    const head = `${method} / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n`;

    for (const [ framing, body ] of [ [ 'Content-Length: 4', 'data' ], [ 'Transfer-Encoding: chunked', '4\r\ndata\r\n0\r\n\r\n' ] ]) {
        const answer = await rawHttp1(server.port, `${head}${framing}\r\n\r\n${body}`);

        assert.ok(answer.endsWith(`\r\n\r\n${method} "data"`), `${method}, ${framing}: ${answer}`);
    }
}
