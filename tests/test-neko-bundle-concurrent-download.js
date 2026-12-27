import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/registry-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';


// Several `neko bundle` can find the esbuild cache empty at the same time. Each
// must work while the others are still downloading, and leave only esbuild behind.
//
// The downloads go through a proxy that sends them to a local server, which
// serves a shell script as esbuild.
const RUNS = 3;

async function makeTarball() {
    const encoder = new TextEncoder();
    // Random, so that half of the compressed file has part of the script too.
    const padding = Array.from({ length: 128 }, () => crypto.randomUUID()).join('');
    const content = encoder.encode(`#!/bin/sh\nexit 0\n# ${padding}\n`);
    const header = new Uint8Array(512);
    const put = (offset, text) => header.set(encoder.encode(text), offset);

    put(0, 'package/bin/esbuild');
    put(100, '0000755\0');
    put(108, '0000000\0');
    put(116, '0000000\0');
    put(124, `${content.length.toString(8).padStart(11, '0')}\0`);
    put(136, '00000000000\0');
    put(148, '        ');
    put(156, '0');
    put(257, 'ustar\x0000');
    put(148, `${header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `);

    const contentBlocks = Math.ceil(content.length / 512) * 512;
    const tar = new Blob([ header, content, new Uint8Array(contentBlocks - content.length + 1024) ]);

    const response = new Response(tar.stream().pipeThrough(new CompressionStream('gzip')));

    return new Uint8Array(await response.arrayBuffer());
}

async function tunnel(conn, port) {
    const client = await conn.opened;
    const reader = client.readable.getReader();
    const writer = client.writable.getWriter();

    await reader.read(); // The CONNECT request.
    await writer.write(new TextEncoder().encode('HTTP/1.1 200 Connection Established\r\n\r\n'));
    reader.releaseLock();
    writer.releaseLock();

    const target = await (await neko.connect('tcp', '127.0.0.1', port)).opened;

    await Promise.allSettled([
        client.readable.pipeTo(target.writable),
        target.readable.pipeTo(client.writable),
    ]);
}

async function testConcurrentDownload() {
    const tarball = await makeTarball();
    const half = tarball.length >> 1;
    const allStarted = Promise.withResolvers();
    const firstExited = Promise.withResolvers();
    let requests = 0;

    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls: { cert, key },
        fetch: () => {
            const turn = requests++ === 0 ? allStarted.promise : firstExited.promise;

            // The delay lets the other processes write what they got so far.
            if (requests === RUNS) {
                setTimeout(allStarted.resolve, 300);
            }

            return new Response(new ReadableStream({
                async start(controller) {
                    controller.enqueue(tarball.slice(0, half));
                    await turn;
                    controller.enqueue(tarball.slice(half));
                    controller.close();
                }
            }));
        },
    });
    const proxy = await neko.listen('tcp', '127.0.0.1', 0);
    const { readable: connections, localPort: proxyPort } = await proxy.opened;

    (async () => {
        for await (const conn of connections) {
            tunnel(conn, server.port);
        }
    })().catch(() => {}); // Closing the proxy ends the loop.

    const home = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-bundle-concurrent-XXXXXX'));

    try {
        const args = [ neko.exePath, 'bundle', path.join(import.meta.dirname, 'helpers', 'bundle-input.js') ];
        const env = {
            NEKO_HOME: home,
            NODE_EXTRA_CA_CERTS: path.join(import.meta.dirname, 'fixtures', 'ca.pem'),
            https_proxy: `http://127.0.0.1:${proxyPort}`,
            no_proxy: 'localhost',
        };
        const runs = Array.from({ length: RUNS }, (_, i) =>
            runProgram([ ...args, path.join(home, `out${i}.js`) ], { env }));

        await Promise.race(runs);
        firstExited.resolve();

        for (const { status, stderr } of await Promise.all(runs)) {
            assert.eq(status.exit_status, 0, `bundling succeeds, stderr: ${stderr}`);
        }

        assert.eq(requests, RUNS, 'every process downloaded esbuild');

        const files = [];

        for await (const version of await neko.readDir(path.join(home, 'esbuild'))) {
            for await (const file of await neko.readDir(path.join(home, 'esbuild', version.name))) {
                files.push(file.name);
            }
        }

        assert.deepEqual(files, [ 'esbuild' ], 'no temporary files are left');
    } finally {
        proxy.close();
        await server.close();
        await neko.remove(home, { recursive: true });
    }
}

// Windows can't run a shell script as esbuild.exe.
if (navigator.userAgentData.platform !== 'Windows') {
    await testConcurrentDownload();
}
