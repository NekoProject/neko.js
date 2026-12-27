// Any number of 1xx responses can come before the real one (RFC 9110 §15.2),
// and over HTTP/2 each has a HEADERS frame of its own. Also while the request
// body is still going out: it must go on.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const SIZE = 300 * 1024;
const INTERIM = 20;

const server = await createScriptedH2Server({
    onHeaders({ conn, sid }) {
        conn.send(status(sid, 100), ...Array.from({ length: INTERIM }, () => status(sid, 103)));
    },
    onRequest({ conn, sid, bodyLen }) {
        conn.send(status(sid, 103), status(sid, 201), data(sid, String(bodyLen)));
    },
});

const { signal, done } = deadline(10000);
const get = await fetch(server.url, { allowInsecure: true, signal });

assert.eq(get.status, 201, 'GET: the real status');
assert.eq(await get.text(), '0', 'GET: the body');

const post = await fetch(server.url, { method: 'POST', body: new Uint8Array(SIZE), allowInsecure: true, signal });

assert.eq(post.status, 201, 'POST: the real status');
assert.eq(await post.text(), String(SIZE), 'POST: the whole body went out');
assert.eq(server.connections, 1, 'the connection stays usable');

done();
server.close();
