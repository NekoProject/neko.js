// A client resets a stream to say that the rest of its request is not coming. If
// both sides ended the stream there is nothing to say, and the reset does harm:
// against rapid reset, Node's server and others with nghttp2 end a connection
// that sent 1000 of them in short order, and with it every request in progress.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, NO_ERROR, status } from './helpers/scripted-h2-server.js';

const { signal, done } = deadline(10000);
let early = false;
const server = await createScriptedH2Server({
    onHeaders({ conn, sid }) {
        if (early) {
            conn.send(status(sid, 200), data(sid, 'early'));
        }
    },
    onRequest({ n, conn, sid }) {
        // the second time, the end of the stream comes with the headers
        conn.send(...n === 2 ? [ status(sid, 204, true) ] : [ status(sid, 200), data(sid, 'ok') ]);
    },
});
const request = async init => (await fetch(server.url, { ...init, allowInsecure: true, signal })).text();

// Frames come in order: a reset would be there before the next request.
assert.eq(await request(), 'ok');
assert.eq(await request(), '');
assert.eq(await request({ method: 'POST', body: 'x' }), 'ok');
assert.eq(await request(), 'ok');
assert.eq(server.resets, [], 'no reset of a stream that ended');

early = true;

const body = new ReadableStream({ start: c => c.enqueue(new Uint8Array(1)) });

assert.eq(await request({ method: 'POST', body, duplex: 'half' }), 'early');

while (!server.resets.length) {
    signal.throwIfAborted();
    await new Promise(r => setTimeout(r, 10));
}

assert.eq(server.resets.map(r => r.error), [ NO_ERROR ], 'a request that did not end is reset');

done();
server.close();
