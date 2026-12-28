import assert from 'neko:assert';

const file = new File([ 'x', 'yz' ], 'a.txt', { type: 'text/plain', lastModified: 1234.5 });
const copy = structuredClone(file);

assert.ok(copy instanceof File);
assert.ok(copy instanceof Blob);
assert.isNot(copy, file);
assert.eq(Object.prototype.toString.call(copy), '[object File]');
assert.eq(copy.name, 'a.txt');
assert.eq(copy.lastModified, 1234.5);
assert.eq(copy.type, 'text/plain');
assert.eq(copy.size, 3);
assert.eq(await copy.text(), 'xyz');

assert.eq(structuredClone(new File([], 'é\ud800', { lastModified: -1 })).name, 'é\ud800');
assert.eq(structuredClone(new File([], '', { lastModified: NaN })).lastModified, 0);

// Like a File itself.
assert.notOk(copy.slice() instanceof File);
assert.throws(() => Object.getOwnPropertyDescriptor(File.prototype, 'name').get.call(new Blob()), TypeError);
