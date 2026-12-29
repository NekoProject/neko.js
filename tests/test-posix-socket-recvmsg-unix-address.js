// recvmsg() returns the whole address of the sender, also a long one of a Unix socket. On macOS that can be longer
// than a struct sockaddr_storage.

import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

import { createSockaddrUn, isMacOS } from './helpers/sockaddr-un.js';
import { withFiles } from './helpers/with-files.js';

function testRecvmsg() {
    const { AF_UNIX, SOCK_DGRAM } = PosixSocket.defines;
    using receiver = new PosixSocket(AF_UNIX, SOCK_DGRAM, 0);
    using sender = new PosixSocket(AF_UNIX, SOCK_DGRAM, 0);
    const receiverAddr = createSockaddrUn('receiver');
    // Not 255 on macOS: some of its kernels drop a datagram whose sender has an address of more than 224 bytes.
    const senderAddr = createSockaddrUn('sender', isMacOS ? 200 : 110);

    receiver.bind(receiverAddr);
    sender.bind(senderAddr);
    sender.sendmsg(receiverAddr, undefined, 0, Uint8Array.of(1, 2, 3));

    const { addr } = receiver.recvmsg(16, 0);

    assert.eq(addr, senderAddr);

    receiver.sendmsg(addr, undefined, 0, Uint8Array.of(4, 5));
    assert.eq(sender.recvmsg(16, 0).data, Uint8Array.of(4, 5));
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    await withFiles({}, dir => {
        neko.chdir(dir);
        testRecvmsg();
    });
}
