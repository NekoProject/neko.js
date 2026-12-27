import assert from 'neko:assert';

// Blob.prototype.bytes(), which File inherits.

const blob = new Blob([ 'ab', new Uint8Array([ 9 ]) ]);
const bytes = await blob.bytes();

assert.ok(bytes instanceof Uint8Array, 'Uint8Array');
assert.eq([ ...bytes ], [ 0x61, 0x62, 9 ], 'content');

bytes[0] = 0;

assert.eq([ ...await blob.bytes() ], [ 0x61, 0x62, 9 ], 'each call returns a copy');
assert.eq([ ...await blob.slice(1).bytes() ], [ 0x62, 9 ], 'slice');
assert.eq((await new Blob().bytes()).length, 0, 'empty blob');
assert.eq([ ...await new File([ 'x' ], 'name').bytes() ], [ 0x78 ], 'File');

// Longer than one chunk of stream().
const large = await new Blob([ new Uint8Array(200_000).fill(7) ]).bytes();

assert.eq(large.length, 200_000, 'large blob: length');
assert.ok(large.every(byte => byte === 7), 'large blob: content');
