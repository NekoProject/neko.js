// A TCPSocket or TLSSocket that was closed before it was open connected all the same.
// Nothing closed that connection, so the server saw it until the program ended.
import assert from 'neko:assert';

import { openFds } from './helpers/open-fds.js';
import { outcome } from './helpers/socket-pair.js';

const server = new TCPServerSocket('127.0.0.1');
const { localPort, readable } = await server.opened;
const connections = readable.getReader();
const fds = await openFds();

for (const Socket of [ TCPSocket, TLSSocket ]) {
    for (const [ host, options ] of [
        [ '127.0.0.1' ],
        [ 'localhost', { dnsQueryType: 'ipv4' } ],
        [ '127.0.0.1', { bindAddr: { ip: '127.0.0.1', port: 0 } } ],
    ]) {
        const socket = new Socket(host, localPort, options);

        socket.close();
        assert.eq(await outcome(socket.opened), 'AbortError', `${Socket.name} to ${host} does not open`);
        assert.eq(await outcome(socket.closed), undefined, `${Socket.name} to ${host} is closed`);
    }
}

assert.eq(await openFds(), fds, 'no file descriptor is left open');

const socket = new TCPSocket('127.0.0.1', localPort);
const opened = await socket.opened;
const { value: connection } = await connections.read();

assert.eq((await connection.opened).remotePort, opened.localPort, 'the server saw no earlier connection');

connection.close();
socket.close();
server.close();
