// The garbage collector still releases a socket that has stopped polling.
import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

const { AF_INET, SOCK_DGRAM } = PosixSocket?.defines ?? {};

function assertCollected(ref, message) {
    neko.engine.gc.run();
    assert.eq(ref.deref(), undefined, message);
}

function pollThen(stop) {
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

    sock.poll({ read() {} });
    stop(sock);

    // The native object, which the public one no longer depends on once it is closed.
    return new WeakRef(sock._psock);
}

// libuv stops polling by itself when the socket has an error, here because nothing
// listens on the port.
async function pollUntilError() {
    const { promise, resolve } = Promise.withResolvers();
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);
    const ref = new WeakRef(sock._psock);

    sock.connect(PosixSocket.createSockaddrIn('127.0.0.1', 1));
    sock.write(new Uint8Array(1));
    sock.poll({ read() {}, error: resolve });
    await promise;

    return ref;
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    assertCollected(pollThen(sock => sock.stopPoll()), 'after stopPoll()');
    assertCollected(pollThen(sock => sock.close()), 'after close()');
    assertCollected(pollThen(sock => {
        sock.poll({ read() {} });
        sock.close();
    }), 'after a second poll() and close()');
    assertCollected(pollThen(sock => {
        sock.stopPoll();
        sock.poll({ read() {} });
        sock.close();
    }), 'after stopPoll(), a second poll() and close()');
}

// kqueue does not report this as an error, so on macOS the socket would keep polling.
if (navigator.userAgentData.platform === 'Linux') {
    assertCollected(await pollUntilError(), 'after an error');
}
