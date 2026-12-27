import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { rawH2Request } from './helpers/raw-h2-client.js';

// A client may stop for a while as it sends a request, eg, because it lost its network. Like Node, the
// server waits: for the headers for a minute, and for the body for five over HTTP/1.1, and with no limit
// over HTTP/2 and HTTP/3. lws would give up after 10 and 15 s.

const HEADERS_MS = 11000;
const BODY_MS = 16500;

const { signal, done } = deadline(30000);
const fetchHandler = async (req, { httpVersion }) => new Response(`${httpVersion} ${await req.text()}`);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

await using server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: fetchHandler });
await using tls = neko.serve({
    port: 0, listenIp: '127.0.0.1', tls: { cert, key, alpn: [ 'h2' ] }, fetch: fetchHandler,
});
const h3 = await serveH3ThroughRelay(fetchHandler);
const { port } = server;

async function h1(first, ms, rest) {
    const { readable, writable } = await (await neko.connect('tcp', '127.0.0.1', port)).opened;
    const writer = writable.getWriter();

    await writer.write(new TextEncoder().encode(first));
    await pause(ms);
    await writer.write(new TextEncoder().encode(rest));

    const { value } = await readable.getReader().read();

    return new TextDecoder().decode(value).split('\r\n\r\n')[1];
}

const post = 'POST / HTTP/1.1\r\nHost: x\r\n';
const body = new ReadableStream({
    async start(controller) {
        controller.enqueue(new TextEncoder().encode('one'));
        // The first piece goes with the headers, the time after the second one is another matter.
        await pause(100);
        controller.enqueue(new TextEncoder().encode('two'));
        await pause(BODY_MS);
        controller.enqueue(new TextEncoder().encode('three'));
        controller.close();
    },
});

assert.eq(await Promise.all([
    h1(post, HEADERS_MS, 'Content-Length: 4\r\n\r\nbody'),
    h1(`${post}Content-Length: 6\r\n\r\none`, BODY_MS, 'two'),
    h1(`${post}Transfer-Encoding: chunked\r\n\r\n3\r\none\r\n`, BODY_MS, '3\r\ntwo\r\n0\r\n\r\n'),
    rawH2Request(tls.port, 'POST', '/', [ 'one', BODY_MS, 'two', 'end' ]),
    h3.fetch('/', { method: 'POST', body, duplex: 'half', signal }).then(response => response.text()),
]), [ '1.1 body', '1.1 onetwo', '1.1 onetwo', '2 onetwo', '3 onetwothree' ]);

done();
await h3.close();
