import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';

// A client gives up uploads while all of them still waits in its queue. The server only sees that their
// streams end, and how much of the connection's data they took. Unless it gives that back, the client
// can send nothing any more after 1 MB, and all requests on the connection hang.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    fetch: () => new Response('answered'),
});

const request = { resets: { count: 20, size: 500000 } };

assert.eq((await requestOverH3(server.port, { request })).body, 'answered');
