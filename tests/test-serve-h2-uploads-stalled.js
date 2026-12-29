// Uploads that do not go on leave the server free for other clients. All connections share the
// buffers for headers, 4 for each descriptor the process may open, and lws keeps that of an upload
// until its end. A few connections could so take all of them.

import assert from 'neko:assert';
import path from 'neko:path';

import { deadline } from './helpers/deadline.js';
import { frame } from './helpers/raw-h2-server.js';

const DESCRIPTORS = 64;
const UPLOADS = 24; // on each connection, which can have no more
const CONNECTIONS = 11;

const HEADERS = 0x1, SETTINGS = 0x4, END_HEADERS = 0x4;

if (navigator.userAgentData.platform !== 'Windows') {
    assert.ok(CONNECTIONS * UPLOADS > 4 * DESCRIPTORS);

    const { signal, done } = deadline(15000);
    const server = neko.spawn([
        'sh', '-c', `ulimit -n ${DESCRIPTORS} && exec "$0" "$@"`, neko.exePath, 'run',
        path.join(import.meta.dirname, 'helpers', 'serve-upload-count.js'),
    ], { stdout: 'pipe' });
    const connections = [];

    try {
        const { value } = await server.stdout.getReader().read();
        const port = Number(new TextDecoder().decode(value));

        const encoder = new TextEncoder();
        const block = new Uint8Array([
            0x83 /* :method POST */, 0x87 /* :scheme https */, 0x84 /* :path / */, 1 /* :authority */, 1, 0x78 /* x */,
        ]);

        for (let i = 0; i < CONNECTIONS; i++) {
            const connection = await neko.connect('tls', '127.0.0.1', port, { alpn: [ 'h2' ], verifyPeer: false });
            const writer = (await connection.opened).writable.getWriter();

            connections.push(connection);
            await writer.write(encoder.encode('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'));
            await writer.write(frame(SETTINGS, 0, 0));

            for (let sid = 1; sid < 2 * UPLOADS; sid += 2) {
                await writer.write(frame(HEADERS, END_HEADERS, sid, block));
            }
        }

        let arrived;

        do {
            arrived = await (await fetch(`https://127.0.0.1:${port}`, { allowInsecure: true, signal })).text();
        } while (Number(arrived) < CONNECTIONS * UPLOADS);
    } finally {
        done();
        connections.forEach(connection => connection.close());
        server.kill();
        await server.wait();
    }
}
