// The reason a certificate was refused goes into the message of the error, so
// it has to be in one line, however many things are wrong.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';

const UNTRUSTED = 'The certificate is not correctly signed by the trusted CA';
const OTHER_NAME = 'The certificate Common Name (CN) does not match with the expected CN';

const { signal, done } = deadline(10000);
const server = neko.serve({ port: 0, listenIp: '127.0.0.1', tls: { cert, key }, fetch: () => new Response('ok') });
const failure = host => fetch(`https://${host}:${server.port}/`, { signal }).then(() => 'none', e => e.message);

try {
    assert.eq(await failure('127.0.0.1'), `Network request failed: ${UNTRUSTED}`);
    // The certificate is for 127.0.0.1.
    assert.eq(await failure('localhost'), `Network request failed: ${OTHER_NAME}; ${UNTRUSTED}`);
} finally {
    done();
    await server.close();
}
