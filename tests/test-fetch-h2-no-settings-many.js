// Requests made at the same time to an HTTP/2 server wait until its SETTINGS arrive on the
// connection of the first one. If they never do, all are given up after 15 seconds, not the
// others after 15 seconds more.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';

const { signal, done } = deadline(22000);
const server = await neko.listen('tls', '127.0.0.1', 0, { cert, key, alpn: [ 'h2' ] });
const { readable, localPort } = await server.opened;
const accepted = [];

(async () => {
    for await (const socket of readable) {
        accepted.push(socket);
    }
})().catch(() => {});

const errors = await Promise.all([ 1, 2, 3 ].map(() =>
    fetch(`https://127.0.0.1:${localPort}/`, { allowInsecure: true, signal }).then(() => 'answered', String)));

assert.eq(errors, Array(3).fill('TypeError: Network request failed: Timed out waiting for h2 SETTINGS'));
assert.eq(accepted.length, 1, 'connections');

done();
accepted.forEach(socket => socket.close());
server.close();
