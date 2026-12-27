import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// The connection closes behind an empty response too, if the client asks for that, and always over
// HTTP/1.0.

const { signal, done } = deadline(5000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const { pathname } = new URL(req.url);

        return pathname === '/redirect' ? Response.redirect('http://x/', 302) :
            new Response(pathname === '/null' ? null : '', { status: pathname === '/null' ? 204 : 200 });
    },
});

for (const path of [ '/', '/null', '/redirect' ]) {
    for (const request of [ `${path} HTTP/1.1\r\nConnection: close`, `${path} HTTP/1.0` ]) {
        const answer = await rawHttp1(server.port, `GET ${request}\r\nHost: x\r\n\r\n`, signal);

        assert.ok(/^HTTP\/1\.. [23]0[024] /.test(answer), `${request}: ${answer}`);
        assert.ok(answer.endsWith('\r\n\r\n'), `${request}: ${answer}`);
    }
}

done();
