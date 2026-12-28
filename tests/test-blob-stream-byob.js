import assert from 'neko:assert';
import { readByob } from './helpers/read-byob.js';

// A BYOB read of Blob.prototype.stream() that waits when the Blob ends is answered.

const parts = [ 'ab', new Blob([ 'cd', 'e' ]), new Uint8Array([ 0x66 ]) ];

assert.eq(await readByob(new Blob([ 'X' ]).stream(), 1), 'X', 'a buffer as long as the Blob');
assert.eq(await readByob(new Blob([ 'hello' ]).stream(), 2), 'hello', 'a shorter buffer');
assert.eq(await readByob(new Blob([ 'hello' ]).stream(), 9), 'hello', 'a longer buffer');
assert.eq(await readByob(new Blob(parts).stream(), 4), 'abcdef', 'several parts');
assert.eq(await readByob(new Blob(parts).slice(1, 4).stream(), 2), 'bcd', 'a slice');
assert.eq(await readByob(new File([ 'hello' ], 'name').stream(), 2), 'hello', 'a File');
assert.eq(await readByob(new Response(new Blob([ 'hello' ])).body, 2), 'hello', 'the body of a Response');

for (const View of [ Uint8Array, Uint16Array, Float64Array, DataView ]) {
    const reader = new Blob().stream().getReader({ mode: 'byob' });
    const { value, done } = await reader.read(new View(new ArrayBuffer(16)));

    assert.eq(done, true, `${View.name}: done`);
    assert.ok(value instanceof View, `${View.name}: the type of the view`);
    assert.eq(value.byteLength, 0, `${View.name}: nothing read`);
    assert.eq(value.buffer.byteLength, 16, `${View.name}: the buffer comes back`);
    await reader.closed;
}

// Several reads that wait at once.
const reader = new Blob([ 'X' ]).stream().getReader({ mode: 'byob' });
const results = await Promise.all([ 1, 2, 3 ].map(size => reader.read(new Uint8Array(size))));

assert.eq(results.map(({ value, done }) => [ done, value.byteLength ]), [ [ false, 1 ], [ true, 0 ], [ true, 0 ] ], 'reads that wait together');

const branches = new Blob([ 'hello' ]).stream().tee();

assert.eq(await Promise.all(branches.map(branch => readByob(branch, 2))), [ 'hello', 'hello' ], 'both branches of tee()');
