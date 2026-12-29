// `polling` tells whether the socket polls: it used to throw while it did.
import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

async function testPolling() {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    const { promise, resolve } = Promise.withResolvers();
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

    assert.eq(sock.polling, false, 'before poll()');
    sock.poll({ write: () => resolve(sock.polling) });
    assert.eq(sock.polling, true, 'after poll()');
    assert.eq(await promise, true, 'in the callback');

    sock.stopPoll();
    assert.eq(sock.polling, false, 'after stopPoll()');
    sock.poll({ read() {} });
    assert.eq(sock.polling, true, 'after another poll()');

    sock.close();
    assert.eq(sock.polling, false, 'after close()');
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    await testPolling();
}
