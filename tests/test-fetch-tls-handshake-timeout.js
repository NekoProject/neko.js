// A server that takes the connection but does not answer the TLS handshake is given up after
// 10 seconds, as in Node.js. A WebSocket does the same.

import assert from 'neko:assert';

import { startSilentServer } from './helpers/silent-server.js';

const server = await startSilentServer();
const start = performance.now();
const [ fetched, connected ] = await Promise.all([
    fetch(`https://127.0.0.1:${server.port}/`).then(() => 'answered', String),
    new Promise(resolve => {
        const ws = new WebSocket(`wss://127.0.0.1:${server.port}/`);

        ws.onerror = () => resolve('error');
        ws.onopen = () => resolve('open');
    }),
]);
const took = performance.now() - start;

assert.eq(fetched, 'TypeError: Network request failed: Timed out waiting SSL');
assert.eq(connected, 'error');
assert.ok(took > 9_000 && took < 14_000, `gave up after ${took} ms`);

server.close();
