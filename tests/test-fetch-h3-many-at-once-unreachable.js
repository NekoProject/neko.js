// Requests made at the same time wait for one HTTP/3 connection. If it does not come up,
// here because nothing answers on the UDP port, they all go over TCP instead, and share
// the HTTP/2 connection there.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, goaway, headers, literal } from './helpers/scripted-h2-server.js';

const REQUESTS = 20;

const { signal, done } = deadline(20000);
const silent = await neko.listen('udp', '127.0.0.1', 0);
const { localPort } = await silent.opened;
const server = await createScriptedH2Server({
    async onRequest({ n, conn, sid }) {
        await conn.send(headers(sid, [ literal('alt-svc', `h3=":${localPort}"`) ]), data(sid, 'ok'));

        if (n === 1) {
            await conn.send(goaway(sid)); // the others are to need a new connection
        }
    },
});
const get = async () => (await fetch(server.url, { allowInsecure: true, signal })).text();

assert.eq(await get(), 'ok');
// Let the client read the GOAWAY first.
await new Promise(r => setTimeout(r, 200));

const start = performance.now();
const answers = await Promise.all(Array.from({ length: REQUESTS }, get));

assert.eq(answers, Array(REQUESTS).fill('ok'));
assert.ok(performance.now() - start > 1000, 'HTTP/3 was tried first');
assert.eq(server.connections, 2, 'connections');

done();
server.close();
silent.close();
