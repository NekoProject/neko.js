// A new request does not wait until each of the uploads on its HTTP/2 connection has sent
// some more.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status, windowUpdate } from './helpers/scripted-h2-server.js';

const UPLOADS = 30;
const SIZE = 10000;
const WITHOUT_CREDIT = 65535; // what the client may send before the server allows more

const { signal, done } = deadline(20000);
const uploads = [];
const sent = () => uploads.reduce((n, u) => n + u.bodyLen, 0);
let first;
let sentBeforeLast;
const server = await createScriptedH2Server({
    credit: false,
    onHeaders(req) {
        if (!first) {
            first = req;
        } else if (uploads.length < UPLOADS) {
            uploads.push(req);
        } else {
            sentBeforeLast = sent();
        }
    },
    onRequest({ conn, sid }) {
        if (sid !== first.sid) {
            conn.send(status(sid, 200), data(sid, 'ok'));
        }
    },
});
const request = async init => (await fetch(server.url, { ...init, allowInsecure: true, signal })).text();

const last = request().then(() => request());
const bodies = Array.from({ length: UPLOADS }, () => request({ method: 'POST', body: new Uint8Array(SIZE) }));

while (sent() < WITHOUT_CREDIT) {
    signal.throwIfAborted();
    await new Promise(r => setTimeout(r, 10));
}

// The server lets the uploads go on and answers the first request at the same time, so
// the last one is made before any upload has sent more.
first.conn.send(new Uint8Array([
    ...windowUpdate(0, UPLOADS * SIZE),
    ...status(first.sid, 200),
    ...data(first.sid, 'ok'),
]));

assert.eq(await last, 'ok');
assert.eq(await Promise.all(bodies), Array(UPLOADS).fill('ok'));
assert.eq(sentBeforeLast, WITHOUT_CREDIT);
assert.eq(server.connections, 1);

done();
server.close();
