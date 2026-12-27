import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// An HTTP/1.0 client that asks to keep the connection is told that the server does: it would take it
// for closed otherwise. As with Node.

const { signal, done } = deadline(5000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: (req, { httpVersion }) => new Response(`${httpVersion} ${new URL(req.url).pathname}`),
});

const answers = await rawHttp1(server.port,
    'GET /1 HTTP/1.0\r\nHost: x\r\nConnection: keep-alive\r\n\r\nGET /2 HTTP/1.0\r\nHost: x\r\n\r\n', signal);
const [ first, second ] = answers.split(/(?=HTTP\/1\.0 200)/);

assert.ok(/\r\nconnection: keep-alive\r\n/i.test(first), first);
assert.ok(first.endsWith('\r\n\r\n1.0 /1'), first);
assert.ok(!/keep-alive/i.test(second), second);
assert.ok(second.endsWith('\r\n\r\n1.0 /2'), second);
done();
