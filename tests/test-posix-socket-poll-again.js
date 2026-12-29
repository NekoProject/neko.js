// poll() replaces the callbacks of an earlier poll(), also when one of them calls it.
import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

function poll(sock, name, calls) {
    const { promise, resolve } = Promise.withResolvers();

    sock.poll({
        write() {
            calls.push(name);
            resolve();
        }
    });

    return promise;
}

async function testReplace() {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);
    const calls = [];

    poll(sock, 'first', calls);
    await poll(sock, 'second', calls);
    sock.close();

    assert.ok(calls.every(name => name === 'second'), 'the first callback does not run');
}

async function testReplaceInCallback() {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);
    const calls = [];
    const { promise, resolve } = Promise.withResolvers();

    sock.poll({
        write() {
            calls.push('first');
            poll(sock, 'second', calls).then(resolve);
            // Must not free the function that is still running.
            neko.engine.gc.run();
        }
    });
    await promise;
    sock.close();

    assert.eq(calls.slice(0, 2), [ 'first', 'second' ]);
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    await testReplace();
    await testReplaceInCallback();
}
