import assert from 'neko:assert';

// FileReader.readAsDataURL(), also with bytes that are not UTF-8.

function readAsDataURL(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

const png = new Uint8Array([ 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a ]);

assert.eq(await readAsDataURL(new Blob([ png ], { type: 'image/png' })), 'data:image/png;base64,iVBORw0KGgo=', 'binary');
assert.eq(await readAsDataURL(new Blob([ '中' ], { type: 'text/plain' })), 'data:text/plain;base64,5Lit', 'text');
assert.eq(await readAsDataURL(new Blob([ 'A' ])), 'data:application/octet-stream;base64,QQ==', 'without a type');
assert.eq(await readAsDataURL(new Blob([])), 'data:application/octet-stream;base64,', 'empty');

// Longer than one chunk of stream(), whose length is no multiple of 3.
const bytes = new Uint8Array(200_000).map((_, i) => i % 251);
const url = await readAsDataURL(new Blob([ bytes ]));
const decoded = Uint8Array.fromBase64(url.slice(url.indexOf(',') + 1));

assert.eq(decoded.length, bytes.length, 'large: length');
assert.ok(decoded.every((byte, i) => byte === bytes[i]), 'large: content');
