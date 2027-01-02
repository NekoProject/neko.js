import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './helpers/h3-client.js';
import { linkLocalAddress } from './helpers/link-local-address.js';

// As test-serve-link-local.js, over HTTP/3.

if (linkLocalAddress) {
    await using server = neko.serve({
        listenIp: linkLocalAddress,
        http3: true,
        tls: { cert, key },
        fetch: () => new Response('hello'),
    });

    assert.eq((await requestOverH3(server.port, { host: linkLocalAddress })).body, 'hello');
}
