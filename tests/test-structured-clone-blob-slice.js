import assert from 'neko:assert';

// A slice refers to a part of the memory of the original. Only that part is copied, and
// neither Blob changes.

const original = new Blob([ 'abcdef', 'ghi' ]);
const slice = original.slice(4, 8);
const reader = slice.stream().getReader();

assert.eq((await reader.read()).value, new TextEncoder().encode('ef'));

const copy = structuredClone(slice);

assert.eq(copy.size, 4);
assert.eq(await copy.text(), 'efgh');
assert.eq((await reader.read()).value, new TextEncoder().encode('gh'), 'a stream that was open goes on');
assert.eq(await slice.text(), 'efgh');
assert.eq(await original.text(), 'abcdefghi');
assert.eq(await structuredClone(copy.slice(1, 3)).text(), 'fg');
