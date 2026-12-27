// A truncated multi-byte sequence costs one U+FFFD and nothing else: the
// characters after it decode as if it had not been there.

import assert from 'neko:assert';

const bytes = (...parts) => new Uint8Array(parts.flat());
const encode = str => [ ...new TextEncoder().encode(str) ];

// Sequences of 2, 3 and 4 bytes, each followed by every other length.
const chars = [ 'é', '你', '😀' ];

for (const cut of chars) {
    const full = encode(cut);

    for (let n = 1; n < full.length; n++) {
        const truncated = full.slice(0, n);

        for (const next of chars) {
            const what = `${n} of ${full.length} bytes, then ${next}`;

            assert.eq(new TextDecoder().decode(bytes(truncated, encode(`A${next}B`))), `\ufffdA${next}B`, what);
            assert.eq(new TextDecoder().decode(bytes(truncated, encode(`${next}B`))), `\ufffd${next}B`, `${what}, adjacent`);

            const decoder = new TextDecoder();
            const chunks = [ truncated, encode('A'), encode(next), encode('B') ];
            const streamed = chunks.map(chunk => decoder.decode(bytes(chunk), { stream: true })).join('') + decoder.decode();

            assert.eq(streamed, `\ufffdA${next}B`, `${what}, streamed`);

            // The end of the input truncates a sequence too.
            assert.eq(decoder.decode(bytes(truncated)), '\ufffd', `${what}, at the end`);
            assert.eq(decoder.decode(bytes(encode(next))), next, `${what}, decoder reused`);

            assert.eq(decoder.decode(bytes(truncated), { stream: true }), '', `${what}, pending`);
            assert.eq(decoder.decode(), '\ufffd', `${what}, flushed`);
            assert.eq(decoder.decode(bytes(encode(next)), { stream: true }), next, `${what}, decoder reused after a flush`);
            assert.eq(decoder.decode(), '', `${what}, nothing left over`);
        }
    }
}
