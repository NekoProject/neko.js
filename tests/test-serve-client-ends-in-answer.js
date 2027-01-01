import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// A client that ends its side while the answer is coming in still gets the rest of it.

// More than fits into the buffers of the sockets, so most of it is still to be sent then.
const SIZE = 20_000_000;

async function run(tls) {
    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls,
        fetch: () => new Response('x'.repeat(SIZE)),
    });
    const socket = await neko.connect(tls ? 'tls' : 'tcp', '127.0.0.1', server.port, tls && { verifyPeer: false });
    const { readable, writable } = await socket.opened;
    const writer = writable.getWriter();
    const reader = readable.getReader();

    await writer.write(new TextEncoder().encode('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n'));

    const { value: first } = await reader.read();
    let size = first.length - new TextDecoder().decode(first).indexOf('\r\n\r\n') - 4;

    await writer.close();

    for (;;) {
        const { done, value } = await reader.read();

        if (done) {
            break;
        }

        size += value.length;
    }

    socket.close();
    assert.eq(size, SIZE);
}

await Promise.all([ run(), run({ cert, key }) ]);
