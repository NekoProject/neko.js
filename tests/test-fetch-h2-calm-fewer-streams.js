// A server that resets requests with ENHANCE_YOUR_CALM gets fewer at once, as many as it
// went on with. Otherwise each request that waits is reset as well, until fetch() gives up.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, ENHANCE_YOUR_CALM, rstStream, status } from './helpers/scripted-h2-server.js';

const CAPACITY = 4;
const REQUESTS = 40;

const { signal, done } = deadline(15000);
let open = 0;
const server = await createScriptedH2Server({
    maxStreams: 20,
    onRequest({ conn, sid }) {
        if (open === CAPACITY) {
            conn.send(rstStream(sid, ENHANCE_YOUR_CALM));

            return;
        }

        open++;
        setTimeout(() => {
            open--;
            conn.send(status(sid, 200), data(sid, 'ok'));
        }, 20);
    },
});
const request = async () => (await fetch(server.url, { allowInsecure: true, signal })).text();

assert.eq(await Promise.all(Array.from({ length: REQUESTS }, request)), Array(REQUESTS).fill('ok'));
assert.eq(server.connections, 1);

// up to 20 go at once before the first reset, and then one too many now and then
assert.ok(server.requests < REQUESTS * 2, `${server.requests} requests reached the server`);

done();
server.close();
