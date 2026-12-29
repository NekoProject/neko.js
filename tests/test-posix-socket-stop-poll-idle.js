// stopPoll() does nothing on a socket that does not poll, and throws on a closed one:
// without an earlier poll() it used to crash the program.
import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

function testOpen() {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

    sock.stopPoll();
    sock.poll({ read() {} });
    sock.stopPoll();
    sock.stopPoll();
    sock.close();
}

function testClosed() {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    const neverPolled = new PosixSocket(AF_INET, SOCK_DGRAM, 0);
    const polled = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

    neverPolled.close();
    assert.throws(() => neverPolled.stopPoll(), { message: 'Socket closed' });

    polled.poll({ read() {} });
    polled.close();
    assert.throws(() => polled.stopPoll(), { message: 'Socket closed' });
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    testOpen();
    testClosed();
}
