// A request queued on another request's connection must survive that request
// timing out: the XHR `timeout` closes the leader's connection, and the fetch
// waiting behind it, which was never sent, gets a connection of its own.
import assert from 'tjs:assert';

import { withWatchdog } from './helpers/delayed-h1-server.js';
import { startHeldHandshakeServer } from './helpers/held-handshake-server.js';

// The TLS handshake of the leader does not get on.
const { base, state, close } = await startHeldHandshakeServer();

const leader = new Promise(resolve => {
    const xhr = new XMLHttpRequest();

    xhr.timeout = 300;
    xhr.ontimeout = () => resolve('timeout');
    xhr.onload = () => resolve(`load ${xhr.responseText}`);
    xhr.onerror = () => resolve('error');
    xhr.open('GET', `${base}/leader`);
    xhr.send();
});

await state.handshaking;

const follower = fetch(`${base}/follower`, { allowInsecure: true }).then(r => r.text(), e => `${e.name}: ${e.message}`);

try {
    const [ l, f ] = await withWatchdog(Promise.all([ leader, follower ]), 'requests');

    assert.eq(l, 'timeout', 'the leader timed out');
    assert.eq(f, 'ok /follower', 'the queued fetch got its body');
    assert.eq(state.connections, 2, 'the queued fetch went out on a connection of its own');
} finally {
    await close();
}
