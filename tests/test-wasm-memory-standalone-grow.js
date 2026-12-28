// Growing a Memory that no module uses detaches its previous ArrayBuffer, as for
// any other Memory (NJS-90).

import assert from 'neko:assert';

{
    const m = new WebAssembly.Memory({ initial: 1, maximum: 3 });
    const { buffer } = m;
    const view = new Uint8Array(buffer);

    view[1] = 6;
    assert.is(m.buffer, buffer, 'the buffer is the same object until the Memory grows');
    assert.eq(m.grow(1), 1, 'grow() returns the previous size');
    assert.eq(buffer.byteLength, 0, 'the old buffer is detached');
    assert.eq(view.length, 0, 'and its views are empty');
    assert.eq(m.buffer.byteLength, 2 * 65536);
    assert.eq(new Uint8Array(m.buffer)[1], 6, 'the contents are kept');
}

{
    const m = new WebAssembly.Memory({ initial: 1 });
    const { buffer } = m;

    new Uint8Array(buffer)[1] = 6;
    assert.eq(m.grow(0), 1);
    assert.eq(buffer.byteLength, 0, 'grow(0) detaches the buffer, too');
    assert.isNot(m.buffer, buffer);
    assert.eq(new Uint8Array(m.buffer)[1], 6);
}

{
    const m = new WebAssembly.Memory({ initial: 1, maximum: 2 });
    const { buffer } = m;

    assert.throws(() => m.grow(2), RangeError, 'beyond the maximum');
    assert.is(m.buffer, buffer, 'nothing changes if grow() fails');
    assert.eq(buffer.byteLength, 65536);
}

{
    const m = new WebAssembly.Memory({ initial: 0 });

    assert.eq(m.buffer.byteLength, 0);
    assert.eq(m.grow(0), 0);
    assert.eq(m.grow(2), 0, 'growing from nothing');
    assert.eq(m.buffer.byteLength, 2 * 65536);
    assert.eq(new Uint8Array(m.buffer)[131071], 0, 'new pages are zeroed');
}
