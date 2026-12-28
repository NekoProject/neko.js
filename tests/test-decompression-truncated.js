import assert from 'neko:assert';

// Compressed data that ends too early is an error, wherever it was cut and however it
// arrives. What was decompressed until then can look like all of the content.

async function read(stream) {
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

function decompress(format, chunks) {
    const input = new ReadableStream({
        start(controller) {
            chunks.forEach(chunk => controller.enqueue(chunk));
            controller.close();
        },
    });

    return read(input.pipeThrough(new DecompressionStream(format)));
}

const text = 'a sample, a sample, another sample';

for (const format of [ 'gzip', 'deflate', 'deflate-raw' ]) {
    const data = await read(new Blob([ text ]).stream().pipeThrough(new CompressionStream(format)));

    for (let length = 0; length <= data.length; length++) {
        const whole = data.slice(0, length);
        const bytes = Array.from(whole, byte => new Uint8Array([ byte ]));

        for (const chunks of [ [ whole ], bytes ]) {
            const name = `${format}, ${length} of ${data.length} bytes in ${chunks.length} chunks`;
            const result = await decompress(format, chunks).catch(e => e);

            if (length < data.length) {
                assert.ok(result instanceof TypeError, `${name}: ${result}`);
            } else {
                assert.eq(new TextDecoder().decode(result), text, name);
            }
        }
    }
}
