import assert from 'neko:assert';

import { createWsPeerServer } from './helpers/scripted-ws-peer.js';

// The connection is already closed when the error event comes, so a listener can't send or close.

const refusing = neko.serve({ port: 0, fetch: () => new Response(null, { status: 404 }) });
const dropping = await createWsPeerServer(async peer => {
    await peer.next();
    peer.close();
});

function run(url, start) {
    const { promise, resolve } = Promise.withResolvers();
    const states = [];
    const ws = new WebSocket(url);

    ws.onopen = () => {
        states.push('open', ws.readyState);
        ws.send('drop');
    };
    ws.onerror = () => {
        states.push('error', ws.readyState);
        ws.send('late');
        ws.close(4001);
        states.push(ws.readyState, ws.bufferedAmount);
    };
    ws.onclose = event => {
        states.push('close', ws.readyState, event.code);
        resolve(states);
    };
    start?.(ws);

    return promise;
}

const closed = [ 'error', 3, 3, 0, 'close', 3, 1006 ];

try {
    assert.eq(await run('ws://127.0.0.1:1/'), closed, 'nobody listens');
    assert.eq(await run(`ws://127.0.0.1:${refusing.port}/`), closed, 'the handshake is refused');
    assert.eq(await run(dropping.url), [ 'open', 1, ...closed ], 'an open connection is lost');
    assert.eq(await run(dropping.url, ws => ws.close()), closed, 'close() before it is open');
} finally {
    dropping.close();
    await refusing.close();
}
