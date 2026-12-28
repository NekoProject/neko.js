import assert from 'neko:assert';

const { buffer } = new Uint8Array([ 0, 7, 8, 9 ]);
const view = new DataView(buffer, 1, 2);
const copy = structuredClone({ view, buffer }, { transfer: [ buffer ] });

assert.ok(copy.view instanceof DataView, 'the copy is a DataView');
assert.is(copy.view.buffer, copy.buffer, 'the copy uses the transferred buffer');
assert.eq(copy.view.byteOffset, 1, 'byteOffset');
assert.eq(copy.view.byteLength, 2, 'byteLength');
assert.eq([ ...new Uint8Array(copy.buffer) ], [ 0, 7, 8, 9 ], 'contents');

assert.ok(buffer.detached, 'the original buffer is detached');
assert.throws(() => view.getUint8(0), TypeError, 'the original view cannot be used');
