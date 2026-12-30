import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// As test-serve-h3-unsent-uploads-data.js, for the number of streams: the server lets a client open
// some hundred, and more as they end. That also goes for those that end before any of them arrived.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: () => new Response('answered'),
});

const request = { resets: { count: 2000, size: 0 } };

assert.eq((await requestOverH3(server.port, { request })).body, 'answered');

// Each of them makes room for only one more, also if its end comes twice, as when an acknowledgment got
// lost. Or a client could have as many open at once as it likes.
let before;
const { limits } = await requestOverH3(server.port, {
    request: {
        resets: { count: 200, size: 0, twice: true },
        before(limits) {
            before = limits;

            return [];
        },
    },
});

assert.ok(limits.streams > before.streams, 'there is room for more');
assert.ok(limits.streams <= before.streams + 201, 'for as many as ended, with the request');
