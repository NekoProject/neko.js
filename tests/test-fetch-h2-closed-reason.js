// When an HTTP/2 connection goes, every request on it fails with it, and each
// must say why, not only the one that opened the connection.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server } from './helpers/scripted-h2-server.js';

const server = await createScriptedH2Server({
    onRequest({ n, conn }) {
        if (n === 2) {
            conn.close();
        }
    },
});

const { signal, done } = deadline(10000);
const results = await Promise.allSettled([ 1, 2 ].map(() => fetch(server.url, { allowInsecure: true, signal })));

for (const { reason } of results) {
    assert.ok(reason instanceof TypeError, `rejected with a TypeError (${reason})`);
    // The server only closes its socket. On macOS, that can end in a reset for the client.
    assert.ok(/^Network request failed: connection closed \((peer closed|rx failed, errno)/.test(reason.message),
        reason.message);
}

assert.eq(server.connections, 1, 'both were on one connection');

done();
server.close();
