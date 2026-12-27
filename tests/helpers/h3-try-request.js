import assert from 'neko:assert';

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };
import { requestOverH3 } from './h3-client.js';


/**
 * Requests / over HTTP/3 from a new neko.serve with the given TLS options, as a client with the
 * given certificate. Returns 'answered', or 'refused' if the server closes the connection because
 * of the certificate, in which case the request must not have got to its handler.
 */
export async function tryRequest(tls, client) {
    let requests = 0;

    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        http3: true,
        tls: { cert, key, ...tls },
        fetch() {
            requests++;

            return new Response('hello');
        },
    });
    const outcome = await requestOverH3(server.port, client) === 'refused' ? 'refused' : 'answered';

    assert.eq(requests, outcome === 'answered' ? 1 : 0, 'requests handled');

    return outcome;
}
