import assert from 'neko:assert';

import caPem from './fixtures/ca.pem' with { type: 'text' };
import certPem from './fixtures/server-cert.pem' with { type: 'text' };
import keyPem from './fixtures/server-key.pem' with { type: 'text' };

const server = await neko.listen('tls', '127.0.0.1', 0, { cert: certPem, key: keyPem });
const { readable, localPort } = await server.opened;
const accepted = readable.getReader();

// A port that was free a moment ago.
const other = await neko.listen('tcp', '127.0.0.1', 0);
const { localPort: freePort } = await other.opened;

other.close();
await other.closed;

const client = await neko.connect('tls', '127.0.0.1', localPort, {
    ca: caPem,
    verifyPeer: false,
    bindAddr: { ip: '127.0.0.1', port: freePort },
});
const info = await client.opened;
const { value: peer } = await accepted.read();
const seen = await peer.opened;

assert.eq(info.localAddress, '127.0.0.1');
assert.eq(info.localPort, freePort, 'the connection comes from the port asked for');
assert.eq(seen.remotePort, freePort, 'the server sees that port');

client.close();
peer.close();
server.close();
