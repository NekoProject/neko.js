// The first address of a name never answers, so fetch tries the second one beside it. The
// socket of the first one used to be closed twice. If its number had been given to another
// socket or file in between, that was closed instead: requests failed, or the program crashed.

import assert from 'neko:assert';

// Other systems do not drop a connection when the queue of the listener is full.
if (navigator.userAgentData.platform === 'Linux') {
    const { PosixSocket } = await import('neko:posix-socket');
    const { AF_INET, SOCK_STREAM } = PosixSocket.defines;
    const kRounds = neko.env.TJS_GC_STRESS ? 1 : 6;
    const kRequests = 20;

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

    let server;

    try {
        server = neko.serve({ port, listenIp: '::1', fetch: () => new Response('ok') });
    } catch {
        // This machine has no IPv6.
    }

    if (server) {
        // Opens sockets all the time, so it gets the number of a closed one at once. Two open
        // sockets with one number mean that somebody else has closed the first of them.
        const worker = new Worker(URL.createObjectURL(new Blob([ `
            import { PosixSocket } from 'neko:posix-socket';

            const { AF_INET, SOCK_STREAM } = PosixSocket.defines;

            onmessage = ({ data: stop }) => {
                let lost = 0;

                postMessage('ready');

                while (!lost && !Atomics.load(stop, 0)) {
                    const sockets = Array.from({ length: 200 }, () => new PosixSocket(AF_INET, SOCK_STREAM, 0));

                    lost = sockets.length - new Set(sockets.map(s => s.fileno)).size;
                    sockets.forEach(s => s.close());
                }

                postMessage(lost);
            };
        ` ])));
        const nextMessage = () => new Promise((resolve, reject) => {
            worker.onmessage = e => resolve(e.data);
            worker.onerror = e => reject(e.error);
        });
        const stop = new Int32Array(new SharedArrayBuffer(4));

        worker.postMessage(stop);
        assert.eq(await nextMessage(), 'ready');

        const lost = nextMessage();

        for (let round = 0; round < kRounds; round++) {
            const texts = await Promise.all(Array.from({ length: kRequests }, async () => {
                // So that each request needs a connection of its own.
                const response = await fetch(`http://localhost:${port}/`, { headers: { connection: 'close' } });

                return response.text();
            }));

            assert.eq(texts.join(''), 'ok'.repeat(kRequests), 'every request is answered');
        }

        Atomics.store(stop, 0, 1);
        assert.eq(await lost, 0, 'no socket of the Worker was closed');

        worker.terminate();
        await server.close();
    }

    queued.close();
    listener.close();
}
