import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };


const bytes = new TextEncoder().encode(cert);

assert.throws(() => new TLSSocket('127.0.0.1', 1, { cert: bytes, key }), TypeError, 'cert');
assert.throws(() => new TLSSocket('127.0.0.1', 1, { cert, key: bytes }), TypeError, 'key');
