// accept() keeps the whole address of the peer, also the longest one that a Unix socket can have. On macOS that is
// longer than a struct sockaddr_storage.

import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

import { createSockaddrUn, isMacOS } from './helpers/sockaddr-un.js';
import { withFiles } from './helpers/with-files.js';

function testAccept() {
    const { AF_UNIX, SOCK_STREAM } = PosixSocket.defines;
    using listener = new PosixSocket(AF_UNIX, SOCK_STREAM, 0);
    using client = new PosixSocket(AF_UNIX, SOCK_STREAM, 0);
    const listenerAddr = createSockaddrUn('listener');
    const clientAddr = createSockaddrUn('client', isMacOS ? 255 : 110);

    listener.bind(listenerAddr);
    listener.listen(1);
    client.bind(clientAddr);
    client.connect(listenerAddr);

    using accepted = listener.accept();

    // The public API does not return this address.
    assert.eq(accepted._psock._sockaddr, clientAddr);
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    await withFiles({}, dir => {
        neko.chdir(dir);
        testAccept();
    });
}
