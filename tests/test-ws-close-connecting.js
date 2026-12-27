import assert from 'tjs:assert';

import { createEchoServer } from './helpers/echo-server.js';

const { server, wsUrl } = createEchoServer();

let opened = false;
let errored = false;

const ws = new WebSocket(wsUrl);

assert.eq(ws.readyState, WebSocket.CONNECTING, 'initial readyState is CONNECTING');

ws.addEventListener('open', () => {
    opened = true;
});

ws.addEventListener('error', () => {
    errored = true;
});

const { promise, resolve } = Promise.withResolvers();

ws.addEventListener('close', resolve);

ws.close(1000, 'closing before open');
assert.eq(ws.readyState, WebSocket.CLOSING, 'readyState is CLOSING after close()');

const e = await promise;

assert.eq(ws.readyState, WebSocket.CLOSED, 'readyState is CLOSED after close event');
assert.eq(e.code, 1006, 'close code is 1006 when closed before open');
assert.eq(e.reason, '', 'close reason is empty when closed before open');
assert.eq(e.wasClean, false, 'wasClean is false when closed before open');
assert.eq(errored, true, 'error event fired');

await server.close();
assert.eq(opened, false, 'open event never fired');
