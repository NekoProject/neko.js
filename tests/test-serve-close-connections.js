import assert from 'tjs:assert';

// server.close() closes the listening socket and the connections one after another. Where the clock moves in
// steps of a millisecond or more (Windows), it can step in between, and then the connections are closed later
// than the socket. The program used to end meanwhile, with exit code 13, because nothing else kept it running.
// More connections make the step more likely to fall there.
const kRounds = neko.env.TJS_GC_STRESS ? 1 : 20;
const kConnections = neko.env.TJS_GC_STRESS ? 5 : 100;

for (let round = 0; round < kRounds; round++) {
    const { promise: allArrived, resolve } = Promise.withResolvers();
    let arrived = 0;

    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        async fetch() {
            if (++arrived === kConnections) {
                resolve();
            }

            // So that each request needs a connection of its own.
            await allArrived;

            return new Response('ok');
        },
    });

    const texts = await Promise.all(Array.from({ length: kConnections }, async () => {
        const response = await fetch(`http://127.0.0.1:${server.port}/`);

        return response.text();
    }));

    assert.eq(texts.join(''), 'ok'.repeat(kConnections), 'every request is answered');

    // So that close() is called shortly after the event loop looked for events, and not while it did.
    await neko.stat(import.meta.path);
    await server.close();
}
