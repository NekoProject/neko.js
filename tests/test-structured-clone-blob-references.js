import assert from 'neko:assert';

// Which objects of a value are the same is kept, also around Blobs and Files.

const blob = new Blob([ 'a' ]);
const file = new File([ 'b' ], 'b.txt');
const object = { blob, file, again: [ file, blob ], others: [] };

object.self = object;

for (let i = 0; i < 20; i++) {
    object.others.push(new Blob([ `blob ${i}` ]), new File([ `file ${i}` ], `${i}`));
}

object.last = object.again;

const copy = structuredClone(object);

assert.is(copy.self, copy);
assert.is(copy.again[1], copy.blob);
assert.is(copy.again[0], copy.file);
assert.is(copy.last, copy.again);
assert.eq(await copy.blob.text(), 'a');
assert.eq(await copy.file.text(), 'b');
assert.eq(new Set(copy.others).size, 40);

for (let i = 0; i < 20; i++) {
    assert.eq(await copy.others[2 * i].text(), `blob ${i}`);
    assert.eq(await copy.others[2 * i + 1].text(), `file ${i}`);
    assert.eq(copy.others[2 * i + 1].name, `${i}`);
}

// Parts of the same memory.
const both = structuredClone([ blob, blob.slice(0), new Blob([ blob, blob ]) ]);

assert.isNot(both[0], both[1]);
assert.eq(await Promise.all(both.map(b => b.text())), [ 'a', 'a', 'aa' ]);
