import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// A client that reads only after its upload still gets an answer that neko.serve gave before the end of it.

const enc = new TextEncoder();

async function run(tls) {
    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls,
        fetch: () => new Response('too large', { status: 413, headers: { connection: 'close' } }),
    });
    const socket = await neko.connect(tls ? 'tls' : 'tcp', '127.0.0.1', server.port, tls && { verifyPeer: false });
    const { readable, writable } = await socket.opened;
    const writer = writable.getWriter();
    const chunk = enc.encode(`10000\r\n${'x'.repeat(0x10000)}\r\n`);

    await writer.write(enc.encode('POST / HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n'));

    // Slower than the server answers.
    for (let i = 0; i < 20; i++) {
        await writer.write(chunk);
        await new Promise(resolve => setTimeout(resolve, 10));
    }

    await writer.write(enc.encode('0\r\n\r\n'));

    const answer = await new Response(readable).text();

    socket.close();
    assert.ok(answer.startsWith('HTTP/1.1 413 '), answer);
    assert.ok(answer.endsWith('too large'), answer);
}

await run();
await run({ cert, key });
