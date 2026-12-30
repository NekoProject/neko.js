// The server of an HTTP/2 connection lets many uploads go on at once, with more than fits into
// the socket. The rest of them follows although the server has nothing more to say.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status, windowUpdate } from './helpers/scripted-h2-server.js';

const WINDOW = 65535; // what the client may send before the server allows more
const UPLOADS = 1000;
const SIZE = 8000; // goes out in one piece, so none of them has more to send after its turn

const { signal, done } = deadline(20000);
const uploads = [];
const sent = () => uploads.reduce((n, u) => n + u.bodyLen, 0);
const finished = [];
const server = await createScriptedH2Server({
    credit: false,
    onHeaders: req => uploads.push(req),
    // Answers come after all uploads: one would have the client look at the connection again.
    onRequest({ conn, sid }) {
        if (finished.push(() => conn.send(status(sid, 200), data(sid, 'ok'))) === UPLOADS) {
            finished.forEach(answer => answer());
        }
    },
});

const body = new Uint8Array(SIZE);
const answers = Promise.all(Array.from({ length: UPLOADS }, async () =>
    (await fetch(server.url, { method: 'POST', body, allowInsecure: true, signal })).text()));

while (sent() < WINDOW) {
    signal.throwIfAborted();
    await new Promise(r => setTimeout(r, 5));
}

uploads[0].conn.send(windowUpdate(0, UPLOADS * SIZE - WINDOW));

assert.eq(await answers, Array(UPLOADS).fill('ok'));
assert.eq(server.connections, 1);

done();
server.close();
