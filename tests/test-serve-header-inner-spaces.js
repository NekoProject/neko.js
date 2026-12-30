import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// The spaces inside a header value are up to the client. Reading them must not keep the server from
// everything else for seconds.

const { signal, done } = deadline(5000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new Response(`${req.headers.get('x-a').length};`),
});

const value = `a${' '.repeat(16000)}b`;
const request = connection => `GET / HTTP/1.1\r\nHost: x\r\nConnection: ${connection}\r\nX-A: ${value}\r\n\r\n`;
const answers = await rawHttp1(server.port, request('keep-alive').repeat(9) + request('close'), signal);

assert.eq(answers.match(/\d+;/g), Array(10).fill(`${value.length};`));
done();
