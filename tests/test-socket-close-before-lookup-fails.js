// `opened` rejected with the error of the lookup when the socket was closed before that failed.
import assert from 'neko:assert';

import { outcome } from './helpers/socket-pair.js';

// Too long for a host name, so that no DNS server is asked.
const host = 'a'.repeat(300);

for (const Socket of [ TCPSocket, TLSSocket ]) {
    assert.eq(await outcome(new Socket(host, 80).opened), 'Error', `${Socket.name}: the lookup fails`);

    const socket = new Socket(host, 80);

    socket.close();
    assert.eq(await outcome(socket.opened), 'AbortError', `${Socket.name}: closed first`);
}
