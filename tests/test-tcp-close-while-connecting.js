// When garbage was collected right after close(), nothing told `opened` that the
// connect was cancelled, and it stayed pending.
import assert from 'neko:assert';

import { outcome } from './helpers/socket-pair.js';

const server = new TCPServerSocket('127.0.0.1');
const { localPort } = await server.opened;
let socket = new TCPSocket('127.0.0.1', localPort);

// Enough for it to resolve the address and start to connect, which ends in a later turn of the loop.
for (let i = 0; i < 10; i++) {
    await null;
}

const opened = outcome(socket.opened);

socket.close();
socket = null;
neko.engine.gc.run();

assert.eq(await opened, 'AbortError');
server.close();
