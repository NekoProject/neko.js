import assert from 'neko:assert';
import { code, decompress, headers, pack } from './helpers/deflate.js';
import { concat } from './helpers/gzip.js';

// Compressed data repeats earlier output by its distance and length. A distance that goes
// back further than the output is an error: what would be there is old memory, such as the
// output of another stream. So are the codes that deflate has no distance or length for.

const fixedBlock = '110';
const a = '10010001';
const length3 = '0000001';
const distance1 = code(0, 5);
const distance2 = code(1, 5);
const distance32768 = code(29, 5) + '1'.repeat(13);
const end = '0000000';

function stored(length) {
    const size = [ length & 255, length >> 8 ];

    return concat([ 0, ...size, ...size.map(byte => byte ^ 255) ], new Uint8Array(length).fill(120));
}

// Leaves something in the memory that the streams below get.
const secret = new Blob([ 'secret;'.repeat(10000) ]).stream().pipeThrough(new CompressionStream('gzip'));
const other = new Uint8Array(await new Response(secret).arrayBuffer());

for (let i = 0; i < 5; i++) {
    assert.eq((await decompress('gzip', [ other ])).text.length, 70000);
}

const invalid = {
    'any distance at the start': pack(fixedBlock + length3 + distance1 + end),
    'the largest distance at the start': pack(fixedBlock + length3 + distance32768 + end),
    'one byte too far': pack(fixedBlock + a + length3 + distance2 + end),
    'distance code 30': pack(fixedBlock + a + length3 + code(30, 5) + end),
    'distance code 31': pack(fixedBlock + a + length3 + code(31, 5) + end),
    'length code 286': pack(fixedBlock + a + code(0b11000110, 8) + distance1 + end),
    'length code 287': pack(fixedBlock + a + code(0b11000111, 8) + distance1 + end),
};

for (const [ name, data ] of Object.entries(invalid)) {
    for (const [ format, header ] of Object.entries(headers)) {
        const { text, error } = await decompress(format, [ concat(header, data) ]);

        assert.ok(error instanceof TypeError, `${name}, ${format}: ${error}`);
        assert.eq(text, '', `${name}, ${format}`);
    }
}

// The output that a distance can refer to counts from the start, not from the last chunk,
// and goes round in a window of 32 KB.
const farthest = pack(fixedBlock + length3 + distance32768 + end);

for (const length of [ 32767, 32768, 32769, 65535 ]) {
    const start = stored(length);

    for (const chunks of [ [ concat(start, farthest) ], [ start, farthest ] ]) {
        const { text, error } = await decompress('deflate-raw', chunks);

        if (length < 32768) {
            assert.ok(error instanceof TypeError, `${length} bytes before: ${error}`);
        } else {
            assert.eq(error, undefined);
            assert.eq(text, 'x'.repeat(length + 3));
        }
    }
}

const { text, error } = await decompress('deflate-raw', [ pack(fixedBlock + a + length3 + distance1 + end) ]);

assert.eq(error, undefined);
assert.eq(text, 'aaaa');
