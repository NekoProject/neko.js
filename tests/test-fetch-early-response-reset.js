// A server that refuses a request body may close right after its answer. With the
// rest of the body unread, that resets the connection, which the client can hear
// of before it has read the answer, from the poll or from a write that fails.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const SIZE = 32 * 1024 * 1024;
const ROUNDS = 10;

const { signal, done } = deadline(10000);
const server = await createScriptedH1Server(async (conn, n) => {
    await conn.head();
    await conn.body(n * 200 * 1024);
    await conn.write('HTTP/1.1 413 Too Large\r\nConnection: close\r\nContent-Length: 9\r\n\r\ntoo large');
    conn.close();
});

const body = new Uint8Array(SIZE);

for (let i = 0; i < ROUNDS; i++) {
    const r = await fetch(server.url, { signal, method: 'PUT', body });

    assert.eq(r.status, 413, `round ${i}: status`);
    assert.eq(await r.text(), 'too large', `round ${i}: body`);
}

done();
server.close();
