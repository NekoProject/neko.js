import assert from 'neko:assert';

// A SharedArrayBuffer in a Blob is copied like an ArrayBuffer, not converted to
// a string. The standard does not allow one; Node takes it.

const buffer = new SharedArrayBuffer(3);
const bytes = new Uint8Array(buffer);

bytes.set([ 1, 2, 3 ]);

const parts = [ buffer, bytes, new DataView(buffer, 1) ];
const blob = new Blob(parts);
const file = new File(parts, 'name');

bytes.fill(9);

assert.eq([ ...await blob.bytes() ], [ 1, 2, 3, 1, 2, 3, 2, 3 ], 'Blob');
assert.eq([ ...await file.bytes() ], [ 1, 2, 3, 1, 2, 3, 2, 3 ], 'File');
