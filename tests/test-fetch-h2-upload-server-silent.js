// lws closes an HTTP/2 client connection after 15 s without anything from the
// server. That is not for it to decide while a request body goes out: a server
// that is slow to consume it has nothing to say until it does. Only the user's
// timeout ends an upload.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status, windowUpdate } from './helpers/scripted-h2-server.js';

// More than the 65535 bytes the client may send without credit.
const SIZE = 100 * 1024;
const SILENT_MS = 18000;

const { signal, done } = deadline(28000);
const server = await createScriptedH2Server({
    credit: false,
    onHeaders({ conn, sid }) {
        setTimeout(() => conn.send(windowUpdate(0, SIZE), windowUpdate(sid, SIZE)), SILENT_MS);
    },
    onRequest({ conn, sid, bodyLen }) {
        conn.send(status(sid, 200), data(sid, String(bodyLen)));
    },
});

const r = await fetch(server.url, {
    method: 'POST',
    body: new Uint8Array(SIZE),
    allowInsecure: true,
    signal,
});

assert.eq(await r.text(), String(SIZE));

done();
server.close();
