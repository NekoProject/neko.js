import assert from 'neko:assert';

// On Windows, a connection to the same machine used to stop the event loop until the next tick of the system clock,
// up to 16 ms, so 50 of them took 0.8 s before anything else could run. The best of some rounds counts, for a machine
// that is busy with something else can delay any of them.
const kConnections = 50;
const kRounds = 5;
const kLimit = 300;

if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: () => new Response('ok') });
let best = Infinity;

for (let round = 0; round < kRounds; round++) {
    const start = performance.now();
    const texts = Promise.all(Array.from({ length: kConnections }, async () => {
        // So that each request needs a connection of its own.
        const response = await fetch(`http://127.0.0.1:${server.port}/`, { headers: { connection: 'close' } });

        return response.text();
    }));

    await new Promise(resolve => setTimeout(resolve, 0));
    best = Math.min(best, performance.now() - start);
    assert.eq((await texts).join(''), 'ok'.repeat(kConnections), 'every request is answered');
}

await server.close();
assert.ok(best < kLimit, `starting ${kConnections} connections took ${Math.round(best)} ms`);
