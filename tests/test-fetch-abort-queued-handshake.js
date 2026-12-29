// A fetch queued on another one's connection, and aborted in the same poll
// batch in which that connection's TLS handshake ends, must not be restarted
// and sent once the queue is broken up, since the server speaks HTTP/1.1: the
// server must never see the aborted path, and every fetch must settle.
//
// The abort is driven from an I/O callback (a read on a signal connection) so
// that it lands inside the poll phase, before the handshake is read. Whether
// both fds are reported in one batch is up to the kernel, so a single attempt
// can miss the window: loop several. With the fix no attempt can fail.
import assert from 'tjs:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { startHeldHandshakeServer } from './helpers/held-handshake-server.js';

const ATTEMPTS = tjs.env.TJS_GC_STRESS ? 5 : 20;

async function attempt(n) {
    const { base, state, close } = await startHeldHandshakeServer();
    const sig = await tjs.listen('tcp', '127.0.0.1', 0);
    const { readable: sigAccept, localPort: sigPort } = await sig.opened;
    const sigConn = await tjs.connect('tcp', '127.0.0.1', sigPort);
    const { readable: sigReadable } = await sigConn.opened;
    const { value: sigSrv } = await sigAccept.getReader().read();
    const sigWriter = (await sigSrv.opened).writable.getWriter();
    const ctrl = new AbortController();

    sigReadable.getReader().read().then(() => ctrl.abort());

    const get = (path, signal) => fetch(base + path, { allowInsecure: true, signal })
        .then(r => r.text()).then(t => t, e => `ERR ${e.name}`);
    const all = Promise.all([ get('/a'), get('/b', ctrl.signal), get('/c') ]);

    await state.handshaking;

    // The signal byte first, so its fd tends to be serviced first in the batch.
    await sigWriter.write(new Uint8Array([ 1 ]));
    state.release();

    const results = await withWatchdog(all, `attempt ${n}`);

    // Give a wrongly restarted /b the time to reach the server.
    await new Promise(r => setTimeout(r, 50));

    assert.eq(results.join(','), 'ok /a,ERR AbortError,ok /c', `attempt ${n}: results`);
    assert.ok(!state.paths.includes('/b'), `attempt ${n}: the aborted /b was sent (server saw ${state.paths.join(',')})`);

    sigConn.close();
    await sig.close();
    await close();
}

for (let i = 1; i <= ATTEMPTS; i++) {
    await attempt(i);
}
