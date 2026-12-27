// A GOAWAY names the last request the server took. Those after it were not
// processed, so they can be sent again whatever their method (RFC 9113 §8.7),
// with their whole body.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, goaway, status } from './helpers/scripted-h2-server.js';

const SIZE = 300 * 1024;
const { signal, done } = deadline(15000);

const server = await createScriptedH2Server({
    // The first connection takes one request, and says so once it has seen three.
    onHeaders({ n, conn }) {
        if (n === 3) {
            conn.send(goaway(1));
        }
    },
    onRequest({ conn, sid, bodyLen }) {
        if (conn.id > 1 || sid === 1) {
            conn.send(status(sid, 200), data(sid, `${conn.id > 1 ? 'again' : 'taken'} ${bodyLen}`));
        }
    },
});

const answers = await Promise.all([ 1, 2, 3 ].map(async () => {
    const r = await fetch(server.url, { method: 'POST', body: new Uint8Array(SIZE), allowInsecure: true, signal });

    return r.text();
}));

assert.eq(answers.sort().join(', '), `again ${SIZE}, again ${SIZE}, taken ${SIZE}`);
assert.eq(server.requests, 5, 'only the two refused were sent again');
assert.eq(server.connections, 2, 'and shared a new connection');

done();
server.close();
