// Deflate data written by hand (RFC 1951), for what no compressor makes.

// Bytes from a string of bits, in the order in which a decoder reads them.
export function pack(bits) {
    const bytes = new Uint8Array(Math.ceil(bits.length / 8));

    for (let i = 0; i < bits.length; i++) {
        bytes[i >> 3] |= Number(bits[i]) << (i & 7);
    }

    return bytes;
}

// Numbers have their lowest bit first, and codes their highest.
function number(value, size) {
    return code(value, size).split('').reverse().join('');
}

export function code(value, size) {
    return value.toString(2).padStart(size, '0');
}

// A last block that defines its own codes. `literals` and `distances` have the length of
// each code, up to 12 bits, and `data` is what follows, as bits.
export function dynamicBlock(literals, distances, data) {
    const order = [ 16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15 ];

    // The lengths are written with a code of their own. With these lengths, its codes for
    // 0 to 12 are those numbers.
    const lengthCode = order.map(length => number(length <= 12 ? 4 : 5, 3)).join('');

    return pack([
        '1',
        number(2, 2),
        number(literals.length - 257, 5),
        number(distances.length - 1, 5),
        number(order.length - 4, 4),
        lengthCode,
        ...[ ...literals, ...distances ].map(length => code(length, 4)),
        data,
    ].join(''));
}

// What comes before the deflate data in each format.
export const headers = {
    'deflate-raw': [],
    'deflate': [ 0x78, 0x9c ],
    'gzip': [ 0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0xff ],
};

// All that can be read of the decompressed data, and the error that ended it.
export async function decompress(format, chunks) {
    const input = new ReadableStream({
        start(controller) {
            chunks.forEach(chunk => controller.enqueue(chunk));
            controller.close();
        },
    });
    const decoder = new TextDecoder();
    let text = '';

    try {
        for await (const chunk of input.pipeThrough(new DecompressionStream(format))) {
            text += decoder.decode(chunk, { stream: true });
        }
    } catch (error) {
        return { text, error };
    }

    return { text };
}
