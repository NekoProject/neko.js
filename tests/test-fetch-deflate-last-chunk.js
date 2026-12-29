import assert from 'neko:assert';

// As in test-decompression-last-chunk.js, for a body that fetch decompresses itself. Bare
// deflate data has no checksum at its end, so nothing else would ask for what is left.

const bodies = {};

for (const format of [ 'deflate', 'deflate-raw' ]) {
    for (const length of [ 32769, 32850, 33000 ]) {
        const stream = new Response('x'.repeat(length)).body.pipeThrough(new CompressionStream(format));

        bodies[`${format}/${length}`] = new Uint8Array(await new Response(stream).arrayBuffer());
    }
}

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const [ , format, length, last ] = new URL(req.url).pathname.split('/');
        const body = bodies[`${format}/${length}`];

        return new Response(new ReadableStream({
            async start(controller) {
                controller.enqueue(body.slice(0, -last));
                await new Promise(resolve => setTimeout(resolve, 20));
                controller.enqueue(body.slice(-last));
                controller.close();
            },
        }), { headers: { 'content-encoding': 'deflate' } });
    },
});

try {
    for (const path of Object.keys(bodies)) {
        for (const last of [ 1, 2, 5 ]) {
            const response = await fetch(`http://127.0.0.1:${server.port}/${path}/${last}`);
            const { byteLength } = await response.arrayBuffer();

            assert.eq(byteLength, Number(path.split('/')[1]), `${path} with a last chunk of ${last}`);
        }
    }
} finally {
    await server.close();
}
