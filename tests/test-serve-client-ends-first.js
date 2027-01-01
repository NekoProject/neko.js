import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestThenEnd } from './helpers/request-then-end.js';

// A client that ends its side right after its request, as `nc -N` does, still gets the whole answer.

const SIZE = 3_000_000;
const HOST = 'HTTP/1.1\r\nHost: localhost\r\n';

async function run(tls) {
    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls,
        async fetch(req) {
            const { pathname } = new URL(req.url);

            if (pathname === '/stream') {
                return new Response(new ReadableStream({
                    start(controller) {
                        controller.enqueue(new TextEncoder().encode('first,'));
                        controller.enqueue(new TextEncoder().encode('last'));
                        controller.close();
                    },
                }));
            }

            return new Response(pathname === '/echo' ? await req.text() : 'x'.repeat(pathname === '/big' ? SIZE : 5));
        },
    });
    const ask = text => requestThenEnd(server.port, text, { tls: Boolean(tls) });
    const [ small, close, big, stream, echo, chunked, pipelined ] = await Promise.all([
        ask(`GET / ${HOST}\r\n`),
        ask(`GET / ${HOST}Connection: close\r\n\r\n`),
        ask(`GET /big ${HOST}\r\n`),
        ask(`GET /stream ${HOST}\r\n`),
        ask(`POST /echo ${HOST}Content-Length: 5\r\n\r\nhello`),
        ask(`POST /echo ${HOST}Transfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n`),
        ask(`GET /big ${HOST}\r\nGET / ${HOST}\r\n`),
    ]);

    assert.ok(small.endsWith('\r\n\r\nxxxxx'), small);
    assert.ok(close.endsWith('\r\n\r\nxxxxx'), close);
    assert.eq(big.length - big.indexOf('\r\n\r\n') - 4, SIZE);
    assert.ok(stream.endsWith('\r\n6\r\nfirst,\r\n4\r\nlast\r\n0\r\n\r\n'), stream);
    assert.ok(echo.endsWith('\r\n\r\nhello'), echo);
    assert.ok(chunked.endsWith('\r\n\r\nhello'), chunked);
    assert.eq(pipelined.split('HTTP/1.1 200').length - 1, 2);
    assert.ok(pipelined.endsWith('\r\n\r\nxxxxx'));
}

await Promise.all([ run(), run({ cert, key }) ]);
