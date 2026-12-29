// Requests made at the same time wait for the connection of the first one, as they can share
// it if the server speaks HTTP/2. If that one is aborted before the connection is up, the
// others share another, in the order they were made, and do not each make their own.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { startHeldHandshakeServer } from './helpers/held-handshake-server.js';

const paths = Array.from({ length: 50 }, (_, i) => `/${i}`);

for (const midHandshake of [ false, true ]) {
    const what = midHandshake ? 'during the handshake' : 'at once';
    const { signal, done } = deadline(15000);
    const { base, state, close } = await startHeldHandshakeServer([ 'h2' ]);
    const ac = new AbortController();
    const get = async (path, signal) => (await fetch(base + path, { allowInsecure: true, signal })).text();
    const first = get('/first', ac.signal).catch(e => e.name);
    const others = Promise.all(paths.map(path => get(path, signal)));

    await (midHandshake ? state.handshaking : new Promise(r => setTimeout(r, 0)));
    ac.abort();

    if (!midHandshake) {
        // The first connection to be accepted may already be the second one.
        state.release();
    }

    assert.eq(await first, 'AbortError', what);
    assert.eq(await others, paths.map(path => `ok ${path}`), what);
    assert.eq(state.paths, paths, `${what}: what the server was asked for`);
    assert.ok(state.connections <= 2, `${what}: ${state.connections} connections`);

    done();
    await close();
}
