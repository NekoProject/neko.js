import assert from 'neko:assert';

const SIZE = 3 * 1024 * 1024 + 7;

// 0 to 250 over and over: a prime number of values, so that a part in the wrong place shows.
function binary() {
    const bytes = new Uint8Array(SIZE);

    for (let i = 0; i < 251; i++) {
        bytes[i] = i;
    }

    for (let filled = 251; filled < SIZE; filled *= 2) {
        bytes.copyWithin(filled, 0, Math.min(filled, SIZE - filled));
    }

    return bytes;
}

// 3 bytes per character, so that a frame ends in the middle of one.
const text = () => '€'.repeat(Math.ceil(SIZE / 3));

const hash = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).toHex();

// Sends a large message of each type with small ones around them.
export function sendMessages(send) {
    send('first');
    send(binary());
    send('between');
    send(text());
    send('last');
}

// Takes the binary message as an ArrayBuffer.
export async function checkMessages(messages) {
    const [ first, bytes, between, chars, last ] = messages;

    assert.eq(messages.length, 5);
    assert.eq([ first, between, last ], [ 'first', 'between', 'last' ]);
    assert.eq(bytes.byteLength, SIZE);
    assert.eq(await hash(bytes), await hash(binary()));
    assert.ok(chars === text(), 'the text is the same');
}
