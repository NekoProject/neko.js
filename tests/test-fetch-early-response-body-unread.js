// A server can answer an HTTP/1.1 request from its headers alone, e.g. to refuse
// a body that is too large, and read no more of it (RFC 9112 §9.3). The answer
// must be read while the body is still going out, or both sides wait for ever.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// More than the socket buffers of both sides hold.
const SIZE = 32 * 1024 * 1024;

const { signal, done } = deadline(10000);
const seen = Promise.withResolvers();
const answer = Promise.withResolvers();

const server = await createScriptedH1Server(async conn => {
    const head = await conn.head();

    if (head.startsWith('PUT')) {
        seen.resolve();
        await answer.promise;
        await conn.write('HTTP/1.1 413 Too Large\r\nContent-Length: 9\r\n\r\ntoo large');
        // Keeps the connection open, and reads no more.
    } else {
        await conn.write('HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\nnext');
    }
});

const put = fetch(server.url, { signal, method: 'PUT', body: new Uint8Array(SIZE) });

await seen.promise;

// Waits for the connection of the PUT, which can take no other request.
const queued = fetch(server.url, { signal });

await new Promise(r => setTimeout(r, 100));
answer.resolve();

const r = await put;

assert.eq(r.status, 413);
assert.eq(await r.text(), 'too large');
assert.eq(await (await queued).text(), 'next', 'a request that waited for the connection gets another one');

done();
server.close();
