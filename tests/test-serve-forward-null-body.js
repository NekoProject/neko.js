import assert from 'neko:assert';
import { rawHttp1 } from './helpers/raw-http1.js';

// A handler that returns what fetch() gave it: nothing may follow the headers of
// a response without a body, or the client takes it for the next response.

const upstream = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new Response(null, { status: Number(new URL(req.url).pathname.slice(1)) }),
});
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => {
        const { pathname } = new URL(req.url);

        return pathname === '/last' ? new Response('last') :
            fetch(`http://127.0.0.1:${upstream.port}${pathname}`, { method: req.method });
    },
});

try {
    for (const [ method, status ] of [ [ 'HEAD', 200 ], [ 'GET', 204 ], [ 'GET', 304 ] ]) {
        const answer = await rawHttp1(server.port, `${method} /${status} HTTP/1.1\r\nHost: a\r\n\r\n` +
            'GET /last HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n');
        const [ first, second, ...rest ] = answer.split('\r\n\r\n');

        assert.ok(first.startsWith(`HTTP/1.1 ${status} `), `${method} ${status}: ${first}`);
        assert.ok(second.startsWith('HTTP/1.1 200 '), `${method} ${status}: what follows is ${second}`);
        assert.eq(rest, [ 'last' ], `${method} ${status}: the next response`);
    }
} finally {
    await server.close();
    await upstream.close();
}
