// Over HTTP/2, a redirect that has arrived before the request is aborted, but that the program
// has not got to yet, is not followed any more. The connection stays up for other requests.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, headers, literal, status } from './helpers/scripted-h2-server.js';

const ac = new AbortController();

const server = await createScriptedH2Server({
    onRequest({ n, conn, sid }) {
        if (n !== 1) {
            conn.send(status(sid, 204, true));

            return;
        }

        // In a timer, because the loop then looks for the response before it ends the request,
        // and not at once, because what was sent before may still be on its way.
        setTimeout(() => {
            conn.send(headers(sid, [ literal('location', '/end') ], true, 302));
            ac.abort();
        }, 20);
    },
});

const { signal, done } = deadline(5000);

try {
    const result = await fetch(server.url, { signal: AbortSignal.any([ ac.signal, signal ]), allowInsecure: true })
        .then(r => r.status, e => e.name);

    assert.eq(result, 'AbortError');
    await new Promise(r => setTimeout(r, 100));
    assert.eq(server.requests, 1, 'requests');

    assert.eq((await fetch(server.url, { signal, allowInsecure: true })).status, 204, 'the next request');
    assert.eq(server.connections, 1, 'connections');
} finally {
    done();
    server.close();
}
