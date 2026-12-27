import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// A response to HEAD and a 304 tell about one that may have a body: with none of their own, they must
// not say that its length is 0. A 204 has no length at all. As with Node.

const { signal, done } = deadline(5000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const [ , status, length ] = new URL(req.url).pathname.split('/');

        return new Response(null, { status: Number(status), headers: length ? { 'content-length': length } : {} });
    },
});

const { port } = server;

async function lengthOf(method, path) {
    const request = `${method} ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`;

    return (await rawHttp1(port, request, signal)).match(/^content-length: (.*)\r$/m)?.[1];
}

assert.eq(await lengthOf('HEAD', '/200'), undefined, 'HEAD');
assert.eq(await lengthOf('HEAD', '/200/5'), '5', 'HEAD, with the length of the handler');
assert.eq(await lengthOf('GET', '/304'), undefined, '304');
assert.eq(await lengthOf('GET', '/304/5'), '5', '304, with the length of the handler');
assert.eq(await lengthOf('GET', '/204'), undefined, '204');
assert.eq(await lengthOf('GET', '/200'), '0', 'any other');
done();
