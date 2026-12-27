import assert from 'neko:assert';

import ca from './fixtures/ca.pem' with { type: 'text' };
import otherCa from './fixtures/other-ca.pem' with { type: 'text' };
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };


// fetch() can't present a client certificate, so the request goes over a TLSSocket.
async function request(ca, clientOptions) {
    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls: { cert, key, ca, requestCert: true },
        fetch: () => new Response('hello'),
    });
    await using client = new TLSSocket('127.0.0.1', server.port, { verifyPeer: false, ...clientOptions });

    try {
        const { readable, writable } = await client.opened;

        await writable.getWriter().write(new TextEncoder().encode('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n'));

        const { value } = await readable.getReader().read();

        return new TextDecoder().decode(value).startsWith('HTTP/1.1 200') ? 'accepted' : 'rejected';
    } catch {
        return 'rejected';
    }
}

// The client's certificate is signed by ca.pem.
const bytes = new TextEncoder().encode(ca);

assert.eq(await request(ca, { cert, key }), 'accepted', 'string');
assert.eq(await request(bytes, { cert, key }), 'accepted', 'Uint8Array');
assert.eq(await request([ otherCa, bytes ], { cert, key }), 'accepted', 'array');
assert.eq(await request([ otherCa ], { cert, key }), 'rejected', 'array without the CA');
assert.eq(await request(bytes, {}), 'rejected', 'no client certificate');
