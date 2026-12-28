import assert from 'neko:assert';

// FileReader.readAsArrayBuffer().

function readAsArrayBuffer(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(blob);
    });
}

const buffer = await readAsArrayBuffer(new Blob([ new Uint8Array([ 0, 255 ]), 'a' ]));

assert.ok(buffer instanceof ArrayBuffer, 'ArrayBuffer');
assert.eq([ ...new Uint8Array(buffer) ], [ 0, 255, 0x61 ], 'content');
assert.eq((await readAsArrayBuffer(new Blob([]))).byteLength, 0, 'empty');

// Longer than one chunk of stream(). The period is no divisor of the length of a chunk,
// so a chunk in the wrong place shows.
const bytes = new Uint8Array(200_000).map((_, i) => i % 251);
const large = new Uint8Array(await readAsArrayBuffer(new Blob([ bytes ])));

assert.eq(large.length, bytes.length, 'large: length');
assert.ok(large.every((byte, i) => byte === bytes[i]), 'large: content');
