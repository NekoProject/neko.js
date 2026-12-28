// A client may send any number of requests without waiting for the answers. After 65 the
// connection used to be closed, and the others were lost.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

const REQUESTS = 500;

const { signal, done } = deadline(20000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => new Response(`<${new URL(req.url).pathname}${await req.text()}>`),
});

let requests = '';
const expected = [];

for (let i = 0; i < REQUESTS; i++) {
    const last = i === REQUESTS - 1 ? 'Connection: close\r\n' : '';

    // Every other one has a body, the next request is right behind that.
    requests += i % 2 ? `POST /${i} HTTP/1.1\r\nHost: x\r\n${last}Content-Length: 4\r\n\r\nbody` :
        `GET /${i} HTTP/1.1\r\nHost: x\r\n${last}\r\n`;
    expected.push(`</${i}${i % 2 ? 'body' : ''}>`);
}

const text = await rawHttp1(server.port, requests, signal);

assert.eq(text.match(/<[^>]*>/g), expected);

done();
