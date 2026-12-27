import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// An empty response leaves the connection open for the next request, sent already or not.

const { signal, done } = deadline(5000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new Response('', { headers: { 'x-path': new URL(req.url).pathname } }),
});

const get = (path, headers = '') => `GET ${path} HTTP/1.1\r\nHost: x\r\n${headers}\r\n`;
const answers = await rawHttp1(server.port, get('/1') + get('/2') + get('/3', 'Connection: close\r\n'), signal);

assert.eq([ ...answers.matchAll(/^x-path: (.*)\r$/gm) ].map(([ , path ]) => path), [ '/1', '/2', '/3' ]);
done();
