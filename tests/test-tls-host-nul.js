// The certificate would be checked against what is before the null byte, so that server would pass.
import assert from 'neko:assert';

import ca from './fixtures/ca.pem' with { type: 'text' };
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

const host = '127.0.0.1\0.trusted.example';
const server = await neko.listen('tls', '127.0.0.1', 0, { cert, key });
const { localPort: port } = await server.opened;

const control = await neko.connect('tls', '127.0.0.1', port, { ca });

control.close();

const error = await neko.connect('tls', host, port, { ca }).then(() => null, e => e);

assert.ok(error instanceof TypeError, `neko.connect(): ${error}`);
assert.throws(() => new TLSSocket(host, port, { ca }), TypeError, 'TLSSocket');
assert.throws(() => new TLSSocket('127.0.0.1', port, { ca, sni: host }), TypeError, 'sni');

server.close();
