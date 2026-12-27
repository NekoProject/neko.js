import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

// A body that is not what its Content-Encoding says fails, as in Node, instead of
// ending with compressed data. Other requests on the connection go on.

const text = 'abc'.repeat(3000);

async function compress(format) {
    const stream = new Response(text).body.pipeThrough(new CompressionStream(format));

    return new Uint8Array(await new Response(stream).arrayBuffer());
}

function flipBit(bytes, at) {
    const copy = bytes.slice();

    copy[at < 0 ? copy.length + at : at] ^= 1;

    return copy;
}

const gzip = await compress('gzip');
const deflate = await compress('deflate');
const plain = new TextEncoder().encode(text);

const bodies = {
    'gzip-checksum': flipBit(gzip, -8),
    'gzip-length': flipBit(gzip, -1),
    'gzip-header': flipBit(gzip, 0),
    'gzip-plain': plain,
    'gzip-short': new TextEncoder().encode('ok'),
    'deflate-checksum': flipBit(deflate, -1),
    'deflate-plain': plain,
};

// In two parts: what is wrong is in the first or, with a checksum, the second one.
function serveBody(req) {
    const { pathname } = new URL(req.url);

    if (pathname === '/slow') {
        return new Response(new ReadableStream({
            async start(controller) {
                controller.enqueue(new TextEncoder().encode('slow, '));
                await slow.promise;
                controller.enqueue(new TextEncoder().encode('but whole'));
                controller.close();
            },
        }));
    }

    const bytes = bodies[pathname.slice(1)];

    return new Response(new ReadableStream({
        async start(controller) {
            controller.enqueue(bytes.slice(0, -9));
            await new Promise(resolve => setTimeout(resolve, 20));
            controller.enqueue(bytes.slice(-9));
            controller.close();
        },
    }), { headers: { 'content-encoding': pathname.slice(1).split('-')[0] } });
}

let slow;

async function check(name, get) {
    slow = Promise.withResolvers();

    const other = await get('/slow');

    for (const path of Object.keys(bodies)) {
        const response = await get(`/${path}`);

        assert.eq(response.status, 200);

        const error = await response.arrayBuffer().then(body => `${body.byteLength} bytes`, e => e);

        assert.ok(error instanceof TypeError, `${name}, ${path}: ${error}`);
        assert.ok(error.message.includes(`not valid ${path.split('-')[0]}`), `${name}, ${path}: ${error.message}`);
    }

    slow.resolve();
    assert.eq(await other.text(), 'slow, but whole', `${name}: another request`);
}

const { signal, done } = deadline(20000);

for (const alpn of [ 'http/1.1', 'h2' ]) {
    const server = neko.serve({ port: 0, listenIp: '127.0.0.1', tls: { cert, key, alpn: [ alpn ] }, fetch: serveBody });

    await check(alpn, path => fetch(`https://127.0.0.1:${server.port}${path}`, { allowInsecure: true, signal }));
    await server.close();
}

const h3 = await serveH3ThroughRelay(serveBody);

await check('h3', path => h3.fetch(path, { signal }));
assert.eq(h3.relay.ports.length, 1, 'all over one HTTP/3 connection');

done();
await h3.close();
