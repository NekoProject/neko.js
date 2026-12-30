// When an HTTP/2 connection gets credit for one more piece of each upload that waits for it,
// that is what each gets, also with more than fits into the socket at once. None of them goes
// on twice while others still wait.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status, windowUpdate } from './helpers/scripted-h2-server.js';

const WINDOW = 65535; // what the client may send before the server allows more
const UPLOADS = 1000;
const PIECE = 8192; // TJS_HTTPCLIENT_WRITE_CHUNK_SIZE
const SIZE = 3 * PIECE;

const { signal, done } = deadline(20000);
const uploads = [];
const sent = () => uploads.reduce((n, u) => n + u.bodyLen, 0);
const server = await createScriptedH2Server({
    credit: false,
    onHeaders: req => uploads.push(req),
    onRequest: ({ conn, sid }) => conn.send(status(sid, 200), data(sid, 'ok')),
});
const until = async bytes => {
    while (sent() < bytes) {
        signal.throwIfAborted();
        await new Promise(r => setTimeout(r, 5));
    }
};

const body = new Uint8Array(SIZE);
const answers = Promise.all(Array.from({ length: UPLOADS }, async () =>
    (await fetch(server.url, { method: 'POST', body, allowInsecure: true, signal })).text()));

await until(WINDOW);

uploads[0].conn.send(windowUpdate(0, UPLOADS * PIECE));
await until(WINDOW + UPLOADS * PIECE);
assert.eq(uploads.filter(u => u.bodyLen < PIECE).length, 0, 'uploads that got nothing');

uploads[0].conn.send(windowUpdate(0, UPLOADS * (SIZE - PIECE) - WINDOW));
assert.eq(await answers, Array(UPLOADS).fill('ok'));
assert.eq(server.connections, 1);

done();
server.close();
