// A socket keeps polling when nothing but its own callbacks refers to it: the garbage
// collector used to close it, and the program ended without a word.
import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

function untilWritable() {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    const { promise, resolve } = Promise.withResolvers();
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

    sock.poll({
        write() {
            resolve('writable');
            // close() throws during the callback itself.
            queueMicrotask(() => sock.close());
        }
    });

    return promise;
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    const writable = untilWritable();

    neko.engine.gc.run();

    // Takes no time, but everything is slow on a GC-stress build.
    const { promise: timeout, resolve } = Promise.withResolvers();
    const timer = setTimeout(resolve, neko.env.TJS_GC_STRESS ? 60000 : 5000, 'timeout');

    assert.eq(await Promise.race([ writable, timeout ]), 'writable');
    clearTimeout(timer);
}
