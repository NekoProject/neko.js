// When a handler answers an upload before all of it came, and has the connection closed, that
// does not wait for the rest.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

const { signal, done } = deadline(4000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response('no', { status: 413, headers: { connection: 'close' } }),
});

const text = await rawHttp1(server.port,
    'POST / HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n', signal);

assert.ok(text.startsWith('HTTP/1.1 413 '), text);
assert.ok(text.endsWith('\r\n\r\nno'), text);

done();
