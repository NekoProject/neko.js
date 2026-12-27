// Only a U+FEFF that starts the stream is a byte order mark. Any other is a
// character of the text and stays in it.

import assert from 'neko:assert';

const BOM = [ 0xef, 0xbb, 0xbf ];
const bytes = (...parts) => new Uint8Array(parts.flat());

function decodeChunks(chunks, options) {
    const decoder = new TextDecoder('utf-8', options);

    return chunks.map(chunk => decoder.decode(bytes(chunk), { stream: true })).join('') + decoder.decode();
}

const cases = [
    [ 'in the middle', bytes(0x61, BOM, 0x62), 'a\ufeffb' ],
    [ 'at the end', bytes(0x61, BOM), 'a\ufeff' ],
    [ 'at the start', bytes(BOM, 0x61), 'a' ],
    [ 'at the start and in the middle', bytes(BOM, 0x61, BOM, 0x62), 'a\ufeffb' ],
    [ 'twice at the start', bytes(BOM, BOM, 0x61), '\ufeffa' ],
    [ 'alone', bytes(BOM), '' ],
    // The replacement character is the first one of the text.
    [ 'after an invalid byte', bytes(0xff, BOM, 0x61), '\ufffd\ufeffa' ],
    [ 'after a truncated sequence', bytes(0xe4, 0xbd, BOM, 0x61), '\ufffd\ufeffa' ],
];

for (const [ name, input, expected ] of cases) {
    assert.eq(new TextDecoder().decode(input), expected, name);

    const inputBytes = [ ...input ];

    assert.eq(decodeChunks(inputBytes.map(b => [ b ])), expected, `${name}, byte by byte`);

    for (let i = 0; i <= inputBytes.length; i++) {
        const chunks = [ inputBytes.slice(0, i), inputBytes.slice(i) ];

        assert.eq(decodeChunks(chunks), expected, `${name}, split at ${i}`);
    }
}

assert.eq(
    decodeChunks([ BOM, [ 0x61 ], BOM, [ 0x62 ] ], { ignoreBOM: true }),
    '\ufeffa\ufeffb',
    'ignoreBOM keeps all of them'
);
assert.eq(decodeChunks([ BOM, [ 0x61 ], BOM ], { fatal: true }), 'a\ufeff', 'fatal');

// Each stream has its own start, also when the decoder is reused.
const decoder = new TextDecoder();

for (let i = 0; i < 2; i++) {
    assert.eq(decoder.decode(bytes(BOM, 0x61), { stream: true }), 'a', `stream ${i}: BOM removed`);
    assert.eq(decoder.decode(bytes(BOM, 0x62), { stream: true }), '\ufeffb', `stream ${i}: later chunk kept`);
    assert.eq(decoder.decode(), '', `stream ${i}: end`);
}

assert.eq(decoder.decode(bytes(BOM, 0x61)), 'a', 'BOM removed after the streams');

// Bodies are decoded with a default TextDecoder.
const text = 'a\ufeffb';

assert.eq(await new Response(`\ufeff${text}`).text(), text, 'Response.text()');
assert.eq(await new Response(`\ufeff${JSON.stringify(text)}`).json(), text, 'Response.json()');
assert.eq(await new Blob([ `\ufeff${text}` ]).text(), text, 'Blob.text()');
