// A server may start its answer before it has read the HTTP/1.1 request body,
// and finish it only once it has: the rest of the body must still go out.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const SIZE = 8 * 1024 * 1024;

const { signal, done } = deadline(10000);
const server = await createScriptedH1Server(async conn => {
    await conn.head();
    await conn.write('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n6\r\nearly \r\n');

    const got = String(await conn.body(SIZE));

    await conn.write(`${got.length.toString(16)}\r\n${got}\r\n0\r\n\r\n`);
});

const r = await fetch(server.url, {
    signal,
    method: 'PUT',
    body: new Uint8Array(SIZE),
});

assert.eq(r.status, 200);
assert.eq(await r.text(), `early ${SIZE}`);

done();
server.close();
