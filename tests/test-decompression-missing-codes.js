import assert from 'neko:assert';
import { decompress, dynamicBlock, headers, pack } from './helpers/deflate.js';
import { concat } from './helpers/gzip.js';

// A block of compressed data can define codes that leave some bits without a meaning. When
// such bits come up, or the codes are not what deflate allows, that is an error. They were
// taken for a zero byte that needs no input, so that the output never ended.

function codes(size, lengths) {
    return Array.from({ length: size }, (_, symbol) => lengths[symbol] ?? 0);
}

const onlyEnd = codes(257, { 256: 1 });
const lengthOrEnd = codes(258, { 97: 1, 256: 2, 257: 2 }); // 0: a, 10: the end, 11: length 3
const noDistance = codes(1, {});
const oneDistance = codes(1, { 0: 1 });
const more = '0'.repeat(400);

const valid = {
    'only a code for the end': [ dynamicBlock(onlyEnd, noDistance, '0'), '' ],
    'no distances, and none used': [ dynamicBlock(lengthOrEnd, noDistance, '0010'), 'aa' ],
    'one distance': [ dynamicBlock(lengthOrEnd, oneDistance, '011010'), 'aaaa' ],
    'as many codes as there can be': [
        dynamicBlock(codes(286, { 97: 1, 256: 1 }), codes(30, { 0: 1 }), '01'), 'a',
    ],
};

for (const [ name, [ data, expected ] ] of Object.entries(valid)) {
    const { text, error } = await decompress('deflate-raw', [ data ]);

    assert.eq(error, undefined, name);
    assert.eq(text, expected, name);
}

// Those that never ended come last. Without a check they take all memory.
const invalid = {
    'no code for the end': dynamicBlock(codes(257, { 97: 1, 98: 1 }), oneDistance, '01' + more),
    'one code of two bits': dynamicBlock(codes(257, { 256: 2 }), noDistance, '00' + more),
    'one distance of two bits': dynamicBlock(lengthOrEnd, codes(1, { 0: 2 }), '110010' + more),
    'too many length codes': dynamicBlock(codes(287, { 97: 1, 256: 1 }), noDistance, '01' + more),
    'too many distance codes': dynamicBlock(codes(257, { 97: 1, 256: 1 }), codes(31, {}), '01' + more),
    'a distance when there are none': dynamicBlock(lengthOrEnd, noDistance, '110' + more),
    'a missing distance': dynamicBlock(lengthOrEnd, oneDistance, '111' + more),
    'a missing code': dynamicBlock(onlyEnd, noDistance, '1' + more),
    'no codes': dynamicBlock(codes(257, {}), noDistance, more),
    'no codes for the lengths': pack('101' + more),
    'no codes, in 11 bytes': new Uint8Array([ 5, 193, 128, 0, 0, 0, 0, 0, 144, 109, 249 ]),
};

for (const [ name, data ] of Object.entries(invalid)) {
    for (const [ format, header ] of Object.entries(headers)) {
        const whole = concat(header, data);
        const bytes = Array.from(whole, byte => new Uint8Array([ byte ]));

        for (const chunks of [ [ whole ], bytes ]) {
            const { text, error } = await decompress(format, chunks);

            assert.ok(error instanceof TypeError, `${name}, ${format} in ${chunks.length} chunks: ${error}`);
            assert.eq(text, '', `${name}, ${format} in ${chunks.length} chunks`);
        }
    }
}
