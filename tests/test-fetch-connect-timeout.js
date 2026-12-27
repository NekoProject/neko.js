// A server that does not answer the connection at all is given up after 10 seconds,
// as in Node.js.

import assert from 'neko:assert';

// Other systems do not drop a connection when the queue of the listener is full.
if (navigator.userAgentData.platform === 'Linux') {
    const { PosixSocket } = await import('neko:posix-socket');
    const { AF_INET, SOCK_STREAM } = PosixSocket.defines;

    const free = await neko.listen('tcp', '127.0.0.1', 0);
    const { localPort: port } = await free.opened;

    free.close();
    await free.closed;

    const listener = new PosixSocket(AF_INET, SOCK_STREAM, 0);

    listener.bind(PosixSocket.createSockaddrIn('127.0.0.1', port));
    listener.listen(0);

    // Nobody accepts it, and the queue has no room for another one.
    const queued = await neko.connect('tcp', '127.0.0.1', port);

    await queued.opened;

    const start = performance.now();
    const error = await fetch(`http://127.0.0.1:${port}/`).then(() => null, e => e);
    const took = performance.now() - start;

    assert.eq(String(error), 'TypeError: Network request failed: Timed out connecting');
    assert.ok(took > 9_000 && took < 14_000, `gave up after ${took} ms`);

    queued.close();
    listener.close();
}
