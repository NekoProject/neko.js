import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3, requestPackets, resetStream } from './helpers/h3-client.js';

// The first request of a connection is cancelled, and that overtakes the request itself. The handler
// does not get it any more, as it is with the later ones.

const paths = [];

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch(req) {
        paths.push(new URL(req.url).pathname);

        return new Response('answered');
    },
});

for (const stream of [ 0, 4 ]) {
    const before = () => [
        resetStream(stream, 200),
        ...requestPackets(server.port, { method: 'POST', path: `/cancelled-${stream}`, stream }),
    ];
    const { body } = await requestOverH3(server.port, { request: { path: `/next-${stream}`, stream: 8, before } });

    assert.eq(body, 'answered');
}

assert.deepEqual(paths, [ '/next-0', '/next-4' ]);
