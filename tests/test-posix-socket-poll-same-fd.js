// libuv polls a descriptor only once: a second socket on the same descriptor cannot
// poll while the first one does. It used to crash the program.
import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

async function testSameFD() {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);
    const wrapped = PosixSocket.createFromFD(sock.fileno);
    const first = Promise.withResolvers();
    const second = Promise.withResolvers();

    sock.poll({ write: first.resolve });
    assert.throws(() => wrapped.poll({ write: second.resolve }), { code: 'EEXIST' });
    assert.eq(wrapped.polling, false);
    wrapped.stopPoll();

    await first.promise;
    sock.stopPoll();

    wrapped.poll({ write: second.resolve });
    assert.throws(() => sock.poll({ write() {} }), { code: 'EEXIST' }, 'also when it has polled before');
    await second.promise;

    wrapped.close();
    sock.close();
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    await testSameFD();
}
