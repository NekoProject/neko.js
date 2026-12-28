// A Memory has at most 65536 pages (4 GiB). An ArrayBuffer has to be smaller
// than 2 GiB, so JS cannot access a Memory from that size on (NJS-86).

import assert from 'neko:assert';

const { Memory } = WebAssembly;

assert.throws(() => new Memory({ initial: 65537 }), RangeError, 'too many pages');
assert.throws(() => new Memory({ initial: 1, maximum: 65537 }), RangeError, 'too large a maximum');
new Memory({ initial: 1, maximum: 65536 });

{
    const m = new Memory({ initial: 1 });
    const { buffer } = m;

    assert.throws(() => m.grow(65536), RangeError, 'more than 65536 pages, without a maximum');
    assert.is(m.buffer, buffer, 'the Memory is unchanged');

    let grown = true;

    try {
        assert.eq(m.grow(32767), 1, 'it can have 2 GiB');
    } catch (e) {
        // Not every system can allocate that much.
        assert.ok(e instanceof RangeError);
        grown = false;
    }

    if (grown) {
        assert.eq(buffer.byteLength, 0, 'the old buffer is detached');
        assert.throws(() => m.buffer, RangeError, 'there is no ArrayBuffer of this size');
        assert.throws(() => m.buffer, RangeError, 'it fails each time');
        assert.eq(m.grow(1), 32768, 'the Memory still works');
    }
}
