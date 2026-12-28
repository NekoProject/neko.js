import assert from 'neko:assert';

// FileReader.readAsText() with content, which used to end the program with a TypeError.

function readAsText(...args) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsText(...args);
    });
}

assert.eq(await readAsText(new Blob([ 'A' ])), 'A', 'one byte');
assert.eq(await readAsText(new Blob([ 'a', new Blob([ 'b', 'c' ]), new Uint8Array([ 0x64 ]) ])), 'abcd', 'parts');
assert.eq(await readAsText(new File([ 'xyz' ], 'name').slice(1)), 'yz', 'slice of a File');
assert.eq(await readAsText(new Blob([ '中文' ]), 'UTF-8'), '中文', 'with an encoding');
assert.eq(await readAsText(new Blob([])), '', 'empty');

// Longer than one chunk of stream(), and the chunks end within a character.
const long = 'a' + '中'.repeat(100_000);

assert.ok(await readAsText(new Blob([ long ])) === long, 'characters across chunks');
