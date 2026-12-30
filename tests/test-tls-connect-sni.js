import assert from 'tjs:assert';

import ca from './fixtures/ca.pem' with { type: 'text' };
import cert from './fixtures/registry-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };


// The certificate is for registry.npmjs.org only, so it is valid for `sni` but not for the address.
const server = new TLSServerSocket('127.0.0.1', { cert, key });
const { localPort } = await server.opened;

const client = new TLSSocket('127.0.0.1', localPort, { ca, sni: 'registry.npmjs.org' });
const { remotePort } = await client.opened;

assert.eq(remotePort, localPort, 'remote port is the port of the server');
client.close();

const error = await new TLSSocket('127.0.0.1', localPort, { ca }).opened.catch(e => e);

assert.ok(error instanceof Error, 'the address is checked without sni');
assert.ok(error.message.includes('Certificate verification failed'), `the certificate is the reason: ${error}`);
server.close();
