import assert from 'tjs:assert';
import { PosixSocket } from 'tjs:posix-socket';

function testValidFD() {
    const { AF_INET, SOCK_DGRAM, SOL_SOCKET, SO_BROADCAST } = PosixSocket.defines;
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);
    const wrapped = PosixSocket.createFromFD(sock.fileno);

    assert.ok(wrapped instanceof PosixSocket);
    assert.eq(wrapped.fileno, sock.fileno);
    assert.eq(wrapped.info, sock.info);

    // The value of an enabled option differs between platforms, but it is never 0.
    const isBroadcast = s => s.getopt(SOL_SOCKET, SO_BROADCAST, 4).some(byte => byte !== 0);

    assert.eq(isBroadcast(sock), false);
    wrapped.setopt(SOL_SOCKET, SO_BROADCAST, new Uint8Array(new Uint32Array([ 1 ]).buffer));
    assert.eq(isBroadcast(sock), true, 'both use the same socket');

    wrapped.close();
    sock.close();
}

function testInvalidFD() {
    assert.throws(() => PosixSocket.createFromFD(-1), {
        name: 'TypeError',
        message: /not a valid filedescriptor/
    });
}

// tjs:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    testValidFD();
    testInvalidFD();
}
