// poll() on a closed socket throws: it used to crash the program.
import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

function testNeverPolled() {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

    sock.close();
    assert.throws(() => sock.poll({ read() {} }), { message: 'Socket closed' });
}

async function testPolledBefore() {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

    sock.poll({ read() {} });
    sock.close();
    assert.throws(() => sock.poll({ read() {} }), { message: 'Socket closed' }, 'while the handle closes');

    await new Promise(resolve => setTimeout(resolve, 10));
    assert.throws(() => sock.poll({ read() {} }), { message: 'Socket closed' }, 'after the handle has closed');
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    testNeverPolled();
    await testPolledBefore();
}
