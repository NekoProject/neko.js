// Fetches issued while another fetch to the same origin is setting up its TLS
// connection are queued on that connection. Aborting that first fetch (the
// leader) closes it, but the queued fetches were never sent: they must go over
// other connections and succeed, not fail with "Network request failed".
import assert from 'tjs:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { startHeldHandshakeServer } from './helpers/held-handshake-server.js';

const settle = p => p.then(r => r.text()).then(t => t, e => `${e.name}: ${e.message}`);
const followers = [ '/f1', '/f2', '/f3' ];

// The leader is aborted before its connection is up, and during the handshake.
for (const midHandshake of [ false, true ]) {
    const what = midHandshake ? 'abort during the handshake' : 'abort at once';
    const { promise: allArrived, resolve: onAllArrived } = Promise.withResolvers();
    // An answered request leaves its connection to the next one. If that happens before all
    // of them looked for one, as it does where the clock is coarse (Windows), they need fewer.
    const { base, state, close } = await startHeldHandshakeServer([ 'http/1.1' ], () => {
        if (state.paths.length === followers.length) {
            onAllArrived();
        }

        return allArrived;
    });
    const ac = new AbortController();
    const leader = settle(fetch(`${base}/leader`, { allowInsecure: true, signal: ac.signal }));
    const others = followers.map(p => settle(fetch(base + p, { allowInsecure: true })));

    await (midHandshake ? state.handshaking : new Promise(r => setTimeout(r, 0)));
    ac.abort();

    if (!midHandshake) {
        // Its connection may not have been accepted, so the first follower's is held.
        state.release();
    }

    const results = await withWatchdog(Promise.all([ leader, ...others ]), what);

    assert.eq(results[0], String(ac.signal.reason), `${what}: the leader was aborted`);
    assert.eq(results.slice(1).join(','), followers.map(p => `ok ${p}`).join(','), `${what}: every follower got its body`);
    assert.eq(state.paths.toSorted().join(','), followers.join(','), `${what}: the server saw each of them once`);

    if (midHandshake) {
        assert.eq(state.connections, 1 + followers.length, `${what}: one fresh connection per follower`);
    }

    await close();
}
