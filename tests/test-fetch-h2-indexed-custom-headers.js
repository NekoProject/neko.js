// A server sends a header it sent before on the connection as the number of its
// entry in HPACK's dynamic table (RFC 7541 §2.3.2), alone or with a new value.
// A custom header has to come out of there with its name. neko.serve never does
// this, so test-fetch-pooled-custom-headers.js does not see it.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { headers, indexed, indexedName, literal, createScriptedH2Server } from './helpers/scripted-h2-server.js';

// The newest entry of the table is 62, so each new one moves the others up.
const answers = [
    [ literal('x-same', 'one'), literal('x-other', 'v0') ],
    [ indexed(63), indexedName(62, 'v1') ],
    [ indexed(64), indexed(62) ],
];

const { signal, done } = deadline(10000);
const server = await createScriptedH2Server({
    onRequest: ({ n, conn, sid }) => conn.send(headers(sid, answers[n - 1], true)),
});

for (const other of [ 'v0', 'v1', 'v1' ]) {
    const res = await fetch(server.url, { allowInsecure: true, signal });

    assert.eq(res.headers.get('x-same'), 'one');
    assert.eq(res.headers.get('x-other'), other);
}

assert.eq(server.connections, 1, 'all of them over one connection');

done();
server.close();
