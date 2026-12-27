import assert from 'neko:assert';

// "Content-Encoding: deflate" is the zlib format, but some servers send bare deflate
// data. Like Node, fetch takes both, whatever part of them comes first.

const text = 'abc'.repeat(3000);
const bodies = {};

for (const format of [ 'deflate', 'deflate-raw' ]) {
    const stream = new Response(text).body.pipeThrough(new CompressionStream(format));

    bodies[format] = new Uint8Array(await new Response(stream).arrayBuffer());
}

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const [ , format, size ] = new URL(req.url).pathname.split('/');
        const body = bodies[format];

        return new Response(new ReadableStream({
            async start(controller) {
                controller.enqueue(body.slice(0, Number(size)));
                await new Promise(resolve => setTimeout(resolve, 20));
                controller.enqueue(body.slice(Number(size)));
                controller.close();
            },
        }), { headers: { 'content-encoding': 'deflate' } });
    },
});

try {
    for (const format of Object.keys(bodies)) {
        for (const size of [ 1, 10 ]) {
            const response = await fetch(`http://127.0.0.1:${server.port}/${format}/${size}`);

            assert.eq(await response.text(), text, `${format}, ${size} bytes first`);
        }
    }
} finally {
    await server.close();
}
