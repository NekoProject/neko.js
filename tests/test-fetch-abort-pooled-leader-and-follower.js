// A queued fetch whose leader's connection was aborted gets one more attempt
// on a connection of its own. Aborting it around that point, in the same tick
// as the leader or shortly after, must reject only that fetch: the others
// still succeed.
import assert from 'tjs:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { startHeldHandshakeServer } from './helpers/held-handshake-server.js';

const settle = p => p.then(r => r.text()).then(t => t, e => e.name);
const later = {
    'same tick': fn => fn(),
    microtask: fn => queueMicrotask(fn),
    'timeout 0': fn => setTimeout(fn, 0),
    'timeout 2': fn => setTimeout(fn, 2),
};

for (const [ when, schedule ] of Object.entries(later)) {
    const { base, state, close } = await startHeldHandshakeServer();
    const leaderAc = new AbortController();
    const followerAc = new AbortController();
    const get = (path, signal) => settle(fetch(base + path, { allowInsecure: true, signal }));
    const all = [ get('/leader', leaderAc.signal), get('/f1'), get('/f2', followerAc.signal), get('/f3') ];

    await state.handshaking;
    leaderAc.abort();
    schedule(() => followerAc.abort());

    const results = await withWatchdog(Promise.all(all), when);

    assert.eq(results.join(','), 'AbortError,ok /f1,AbortError,ok /f3', `follower aborted: ${when}`);

    await close();
}
