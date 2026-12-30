// An HTTP/2 connection can end when requests have their streams on it already, but none of them
// was sent yet. They share a new one, and do not each make their own.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, ENHANCE_YOUR_CALM, goaway, status } from './helpers/scripted-h2-server.js';

const { signal, done } = deadline(10000);
const server = await createScriptedH2Server({
    // The client reads the end of the first connection together with what opens it.
    onConnect: conn => conn.id === 1 ? goaway(0, ENHANCE_YOUR_CALM) : undefined,
    onRequest: ({ conn, sid }) => conn.send(status(sid, 200), data(sid, 'ok')),
});
const answers = await Promise.all(Array.from({ length: 50 }, async (_, i) => {
    try {
        const r = await fetch(server.url, { method: i % 2 ? 'POST' : 'GET', allowInsecure: true, signal });

        return await r.text();
    } catch (e) {
        return e.name;
    }
}));

// The first request made the connection that failed. That one is not made again.
assert.eq(answers, [ 'TypeError', ...Array(49).fill('ok') ]);
assert.eq(server.requests, 49, 'sent once');
assert.eq(server.connections, 2, 'connections');

done();
server.close();
