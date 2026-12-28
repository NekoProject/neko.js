import assert from 'neko:assert';

// Objects that share a buffer or appear more than once do so in the copy, too.

const buffer = new Uint8Array([ 0, 1, 2, 3, 4, 5, 6, 7 ]).buffer;
const view = new DataView(buffer, 2, 4);
const bytes = new Uint8Array(buffer, 1, 3);

for (const value of [ { view, buffer, bytes }, { buffer, bytes, view }, { bytes, view, buffer } ]) {
    const order = Object.keys(value).join();
    const copy = structuredClone(value);

    assert.is(copy.view.buffer, copy.buffer, `${order}: the view uses the copied buffer`);
    assert.is(copy.bytes.buffer, copy.buffer, `${order}: the array uses the copied buffer`);
    assert.isNot(copy.buffer, buffer, `${order}: the buffer is copied`);
    copy.view.setUint8(0, 99);
    assert.eq(copy.bytes[1], 99, `${order}: the array sees what the view writes`);
}

// `after` is first seen after the view: a reference to it is wrong if the
// reader and the writer count the view and its buffer differently.
const after = { name: 'after' };
const copy = structuredClone({
    view,
    again: view,
    after,
    map: new Map([ [ view, after ], [ after, view ] ]),
    set: new Set([ view, after ]),
    buffer,
});

assert.ok(copy.view instanceof DataView, 'the view is copied');
assert.is(copy.again, copy.view, 'the same view in the object');
assert.eq(copy.after, after, 'the object after the view is copied');
assert.is(copy.map.get(copy.view), copy.after, 'the view as a key of a Map');
assert.is(copy.map.get(copy.after), copy.view, 'the view as a value of a Map');
assert.eq([ ...copy.set ].length, 2, 'size of the Set');
assert.ok(copy.set.has(copy.view), 'the view in a Set');
assert.ok(copy.set.has(copy.after), 'the object after the view in a Set');
assert.is(copy.buffer, copy.view.buffer, 'the buffer after its view');
