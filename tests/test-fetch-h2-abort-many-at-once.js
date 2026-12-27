// Aborting many requests at once leaves the others on the connection alone. More than 50
// used to end it.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const REQUESTS = 80;

const { signal, done } = deadline(20000);
const { promise: allThere, resolve: onAllThere } = Promise.withResolvers();
const { promise: allReset, resolve: onAllReset } = Promise.withResolvers();
let first;
const server = await createScriptedH2Server({
    onRequest(req) {
        first ??= req;

        if (req.n === REQUESTS + 1) {
            onAllThere();
        }
    },
    onReset() {
        if (server.resets.length === REQUESTS) {
            onAllReset();
        }
    },
});

const kept = fetch(server.url, { allowInsecure: true, signal }).then(res => res.text());
const ac = new AbortController();
const aborted = Array.from({ length: REQUESTS },
    () => fetch(server.url, { allowInsecure: true, signal: ac.signal }).then(() => 'answered', e => e.name));

await Promise.race([ allThere, kept ]);
ac.abort();

assert.eq(await Promise.all(aborted), Array(REQUESTS).fill('AbortError'));

await Promise.race([ allReset, kept ]);
first.conn.send(status(first.sid, 200), data(first.sid, 'ok'));

assert.eq(await kept, 'ok');
assert.eq(server.connections, 1);

done();
server.close();
