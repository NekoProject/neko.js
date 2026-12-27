// Over HTTP/1.1 a connection carries one response at a time. A request made
// while another response from the same server is still open, here an event
// stream that never ends, must get a connection of its own rather than wait for
// the end of it. Once free again, that connection is used for the next request.
import assert from 'neko:assert';

import { startDelayedServer, withWatchdog } from './helpers/delayed-h1-server.js';

const { base, state, close } = await startDelayedServer(() => 0);
const ac = new AbortController();
const stream = await withWatchdog(fetch(`${base}/stream`, { signal: ac.signal }), 'stream');
const reader = stream.body.getReader();

await reader.read();

for (const path of [ '/a', '/b', '/c' ]) {
    const res = await withWatchdog(fetch(base + path), path);

    assert.eq(await res.text(), `ok ${path}`, `${path} is answered`);
}

assert.eq(state.connections, 2, `one connection for the stream, one for the others (accepted ${state.connections})`);

ac.abort();
await reader.read().catch(() => {});
await close();
