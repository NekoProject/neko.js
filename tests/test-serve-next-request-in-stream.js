import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';

// A client may send its next request while a streamed response is still going. It gets all of that response, and then
// the answer to the next one. The connection used to be closed as soon as the next request came in.

const { signal, done } = deadline(20_000);
const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
const encoder = new TextEncoder();

const NEXT = 'POST /echo HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: 4\r\n\r\nnext';

// The parts of the first request, and of the next one. The second part of each only comes once the response has begun.
const CASES = {
    'GET': [ 'GET /stream HTTP/1.1\r\nHost: x\r\n\r\n', NEXT ],
    'GET, and the next request comes in two parts': [
        'GET /stream HTTP/1.1\r\nHost: x\r\n\r\n', NEXT.slice(0, 30), NEXT.slice(30),
    ],
    'POST': [ 'POST /stream HTTP/1.1\r\nHost: x\r\nContent-Length: 4\r\n\r\nbody', NEXT ],
    'POST whose body ends after the response has begun': [
        'POST /stream HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n4\r\nbody\r\n', '0\r\n\r\n', NEXT,
    ],
};

async function run(name, [ first, ...rest ], tls) {
    const sent = Promise.withResolvers();

    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls,
        fetch: async req => {
            if (new URL(req.url).pathname === '/echo') {
                return new Response(`<${await req.text()}>`);
            }

            return new Response(new ReadableStream({
                async start(controller) {
                    controller.enqueue(encoder.encode('<begin>'));
                    await sent.promise;
                    controller.enqueue(encoder.encode('<end>'));
                    controller.close();
                },
            }));
        },
    });
    const socket = await neko.connect(tls ? 'tls' : 'tcp', '127.0.0.1', server.port,
        tls ? { verifyPeer: false } : undefined);
    const { readable, writable } = await socket.opened;
    const writer = writable.getWriter();
    const decoder = new TextDecoder();
    let answer = '';

    await writer.write(encoder.encode(first));

    for await (const chunk of readable) {
        answer += decoder.decode(chunk, { stream: true });

        if (rest.length && answer.includes('<begin>')) {
            for (const part of rest.splice(0)) {
                await writer.write(encoder.encode(part));
                // Nothing tells when the server has read it.
                await new Promise(resolve => setTimeout(resolve, 100));
            }

            sent.resolve();
        }
    }

    socket.close();
    assert.eq(answer.match(/HTTP\/1\.1 200|<[^>]*>/g),
        [ 'HTTP/1.1 200', '<begin>', '<end>', 'HTTP/1.1 200', '<next>' ], `${name}, ${tls ? 'TLS' : 'plaintext'}`);
}

const runs = Object.entries(CASES).flatMap(([ name, parts ]) => [ run(name, parts), run(name, parts, { cert, key }) ]);

await Promise.race([ Promise.all(runs), aborted ]);
done();
