import assert from 'neko:assert';

const bytes = Uint8Array.from({ length: 16 }, (_, i) => i);

for (const [ name, view ] of Object.entries({
    'offset and length': new DataView(bytes.buffer, 5, 3),
    'offset only': new DataView(bytes.buffer, 5),
    'whole buffer': new DataView(bytes.buffer),
    'empty, at the end': new DataView(bytes.buffer, 16),
    'empty buffer': new DataView(new ArrayBuffer(0)),
})) {
    const copy = structuredClone(view);

    assert.ok(copy instanceof DataView, `${name}: is a DataView`);
    assert.isNot(copy, view, `${name}: is another object`);
    assert.eq(copy.byteOffset, view.byteOffset, `${name}: byteOffset`);
    assert.eq(copy.byteLength, view.byteLength, `${name}: byteLength`);
    assert.eq(copy.buffer, view.buffer, `${name}: contents of the whole buffer`);
}

const view = new DataView(bytes.buffer, 5, 3);
const copy = structuredClone(view);

copy.setUint8(0, 99);
assert.eq(copy.getUint8(0), 99, 'the copy can be written');
assert.eq(view.getUint8(0), 5, 'the original has its own memory');

class MyView extends DataView {}

const special = new MyView(bytes.buffer, 5, 3);

special.extra = 1;

const plain = structuredClone(special);

assert.is(Object.getPrototypeOf(plain), DataView.prototype, 'a subclass becomes a DataView');
assert.eq(Object.keys(plain), [], 'properties are not copied');
assert.eq(plain.getUint8(0), 5, 'contents of the copy of a subclass');
