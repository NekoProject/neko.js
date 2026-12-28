import assert from 'neko:assert';

// The decoder has a window of 32 KB. If that is full when the last chunk arrives, some
// output is still waiting in it when all input has been read.

for (const format of [ 'gzip', 'deflate', 'deflate-raw' ]) {
    for (let length = 32760; length < 33100; length += 11) {
        const input = new Blob([ 'x'.repeat(length) ]).stream().pipeThrough(new CompressionStream(format));
        const data = new Uint8Array(await new Response(input).arrayBuffer());

        for (const last of [ 1, 2, 5 ]) {
            const chunks = new ReadableStream({
                start(controller) {
                    controller.enqueue(data.slice(0, -last));
                    controller.enqueue(data.slice(-last));
                    controller.close();
                },
            });
            const output = chunks.pipeThrough(new DecompressionStream(format));
            const { byteLength } = await new Response(output).arrayBuffer();

            assert.eq(byteLength, length, `${format} with a last chunk of ${last}`);
        }
    }
}
