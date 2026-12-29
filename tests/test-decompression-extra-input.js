import assert from 'neko:assert';
import { concat } from './helpers/gzip.js';

// Anything that follows the compressed data is an error, wherever the input is cut. That
// includes another gzip member: the Compression Standard wants one only. A reader still
// gets what was decompressed before it.

async function compress(format, text) {
    const stream = new Blob([ text ]).stream().pipeThrough(new CompressionStream(format));

    return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Reads while the chunks are written, so nothing that was decompressed is dropped.
async function decompress(format, chunks) {
    const { readable, writable } = new DecompressionStream(format);
    const decoder = new TextDecoder();
    let text = '';
    let error;

    const read = (async () => {
        try {
            for await (const chunk of readable) {
                text += decoder.decode(chunk, { stream: true });
            }
        } catch (e) {
            error = e;
        }
    })();
    const writer = writable.getWriter();
    const written = [ ...chunks.map(chunk => writer.write(chunk)), writer.close() ];

    await Promise.allSettled(written);
    await read;

    return { text, error };
}

const none = new Uint8Array(0);

// More than the 32 KB that the decoder keeps, so that the end is not reached at once.
for (const text of [ 'first,', '', 'long '.repeat(20000) ]) {
    for (const format of [ 'gzip', 'deflate', 'deflate-raw' ]) {
        const data = await compress(format, text);
        const extras = {
            'the same again': data,
            'garbage': new TextEncoder().encode('garbage'),
            'a zero byte': new Uint8Array(1),
            'a line break': new Uint8Array([ 10 ]),
        };

        for (const [ what, extra ] of Object.entries(extras)) {
            const all = concat(data, extra);
            const inputs = {
                'one chunk': [ all ],
                'two chunks': [ data, extra ],
                'an empty chunk between': [ data, none, extra ],
                'a cut before the end': [ all.slice(0, data.length - 1), all.slice(data.length - 1) ],
                'single bytes': Array.from(all, byte => new Uint8Array([ byte ])),
            };

            for (const [ how, chunks ] of Object.entries(inputs)) {
                const name = `${text.length} characters of ${format}, then ${what}, ${how}`;
                const result = await decompress(format, chunks);

                assert.ok(result.error instanceof TypeError, `${name}: ${result.error}`);
                assert.ok(result.text === text, `${name}: read ${result.text.length} characters`);
            }
        }

        const result = await decompress(format, [ data, none, none ]);

        assert.eq(result.error, undefined, `${format}, then empty chunks`);
        assert.ok(result.text === text, `${format}, then empty chunks`);
    }
}
