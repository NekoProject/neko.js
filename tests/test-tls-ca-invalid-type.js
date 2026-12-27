import assert from 'neko:assert';

import ca from './fixtures/ca.pem' with { type: 'text' };
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };


const invalid = {
    'true': true,
    'number': 1,
    'object': { ca },
    'ArrayBuffer': new TextEncoder().encode(ca).buffer,
    'array with undefined': [ ca, undefined ],
    'nested array': [ [ ca ] ],
};

for (const [ name, value ] of Object.entries(invalid)) {
    assert.throws(() => new TLSSocket('127.0.0.1', 1, { ca: value }), TypeError, `TLSSocket, ${name}`);
    assert.throws(() => new TLSServerSocket('127.0.0.1', { cert, key, ca: value }), TypeError,
        `TLSServerSocket, ${name}`);
    assert.throws(() => neko.serve({ port: 0, tls: { cert, key, ca: value }, fetch: () => new Response() }), TypeError,
        `neko.serve, ${name}`);
}
