import assert from 'neko:assert';
import { concat } from './helpers/gzip.js';

// Unlike DecompressionStream, and like Node, fetch ignores what follows the deflate data of
// a body.

const text = 'a sample, a sample, another sample';
const bodies = {};

for (const format of [ 'deflate', 'deflate-raw' ]) {
    const stream = new Response(text).body.pipeThrough(new CompressionStream(format));

    bodies[format] = new Uint8Array(await new Response(stream).arrayBuffer());
}

const extra = new TextEncoder().encode('garbage');
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const [ , format, chunks ] = new URL(req.url).pathname.split('/');
        const body = bodies[format];

        return new Response(new ReadableStream({
            async start(controller) {
                if (chunks === '1') {
                    controller.enqueue(concat(body, extra));
                } else {
                    controller.enqueue(body);
                    await new Promise(resolve => setTimeout(resolve, 20));
                    controller.enqueue(extra);
                }

                controller.close();
            },
        }), { headers: { 'content-encoding': 'deflate' } });
    },
});

try {
    for (const format of Object.keys(bodies)) {
        for (const chunks of [ 1, 2 ]) {
            const response = await fetch(`http://127.0.0.1:${server.port}/${format}/${chunks}`);

            assert.eq(await response.text(), text, `${format} in chunks: ${chunks}`);
        }
    }
} finally {
    await server.close();
}
