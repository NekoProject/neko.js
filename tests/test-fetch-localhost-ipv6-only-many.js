// The server listens on ::1 only, so each request tries 127.0.0.1 first. On Windows that is
// only refused after 2 s, and both addresses are tried side by side meanwhile. The socket of
// the one that lost used to be closed twice, the second time when its number already belonged
// to another connection: requests failed, or the program crashed.

import assert from 'neko:assert';

const kRounds = neko.env.TJS_GC_STRESS ? 1 : 10;
const kRequests = neko.env.TJS_GC_STRESS ? 5 : 20;

let server;

try {
    server = neko.serve({ port: 0, listenIp: '::1', fetch: () => new Response('ok') });
} catch {
    // This machine has no IPv6.
}

for (let round = 0; server && round < kRounds; round++) {
    const texts = await Promise.all(Array.from({ length: kRequests }, async () => {
        // So that each request needs a connection of its own.
        const response = await fetch(`http://localhost:${server.port}/`, { headers: { connection: 'close' } });

        return response.text();
    }));

    assert.eq(texts.join(''), 'ok'.repeat(kRequests), 'every request is answered');
}

await server?.close();
