// Requests made at the same time to an HTTP/1.1 server each get a connection,
// so that none waits for another one's response: here the server answers none
// until it has them all. The next ones use those connections again.
import assert from 'neko:assert';

import { startDelayedServer, withWatchdog } from './helpers/delayed-h1-server.js';

const REQUESTS = neko.env.TJS_GC_STRESS ? 10 : 50;
const all = Promise.withResolvers();
const { base, state, close } = await startDelayedServer(() => 0, async () => {
    if (state.paths.length === REQUESTS) {
        all.resolve();
    }

    await all.promise;
});
const paths = Array.from({ length: REQUESTS }, (_, i) => `/r${i}`);

for (const round of [ 'first', 'second' ]) {
    const bodies = await withWatchdog(Promise.all(paths.map(p => fetch(base + p).then(r => r.text()))), round);

    assert.eq(bodies.join(','), paths.map(p => `ok ${p}`).join(','), `${round} round: every fetch got its body`);
    assert.eq(state.connections, REQUESTS, `${round} round: accepted ${state.connections} connections`);
}

assert.eq(state.paths.length, 2 * REQUESTS, 'the server saw each request once');

await close();
