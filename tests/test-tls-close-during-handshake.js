// close() during the TLS handshake left `opened` pending.
import assert from 'neko:assert';

import { outcome } from './helpers/socket-pair.js';

const server = new TCPServerSocket('127.0.0.1');
const { localPort, readable } = await server.opened;
const socket = new TLSSocket('127.0.0.1', localPort);
const { value: connection } = await readable.getReader().read();
const reader = (await connection.opened).readable.getReader();

// The client has begun the handshake. This server doesn't answer it.
await reader.read();

const opened = outcome(socket.opened);

socket.close();
assert.eq(await opened, 'AbortError');
assert.eq(await outcome(socket.closed), undefined, 'closed resolves');

while (!(await reader.read()).done) {
    // Wait for the end of the connection.
}

connection.close();
server.close();
