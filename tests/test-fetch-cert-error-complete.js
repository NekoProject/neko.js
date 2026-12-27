// A certificate can be wrong in more than one way. The error names all of them,
// and none is cut short: that the CA is not trusted comes last.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';

const { signal, done } = deadline(10000);
const server = neko.serve({ port: 0, listenIp: '127.0.0.1', tls: { cert, key }, fetch: () => new Response('ok') });

try {
    // The certificate is for 127.0.0.1.
    let error;

    try {
        await fetch(`https://localhost:${server.port}/`, { signal });
    } catch (e) {
        error = e;
    }

    assert.ok(error instanceof TypeError, `rejected with a TypeError (${error})`);
    assert.ok(error.message.includes('does not match with the expected CN'), error.message);
    assert.ok(error.message.includes('not correctly signed by the trusted CA'), error.message);
} finally {
    done();
    await server.close();
}
