// When JS or an instance grows a Memory, everyone who uses it sees the new size,
// and the previous ArrayBuffer is detached (NJS-86).

import assert from 'neko:assert';

// (module (import "env" "m" (memory 1))
//         (func (export "load") (param i32) (result i32) (i32.load8_u (local.get 0)))
//         (func (export "store") (param i32 i32) (i32.store8 (local.get 0) (local.get 1)))
//         (func (export "size") (result i32) (memory.size))
//         (func (export "grow") (param i32) (result i32) (memory.grow (local.get 0))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 15, 3, 96, 1, 127, 1, 127, 96, 2, 127, 127, 0, 96, 0, 1, 127,
    2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 1,
    3, 5, 4, 0, 1, 2, 0,
    7, 30, 4, 4, 108, 111, 97, 100, 0, 0, 5, 115, 116, 111, 114, 101, 0, 1, 4, 115, 105, 122, 101, 0, 2,
    4, 103, 114, 111, 119, 0, 3,
    10, 31, 4, 7, 0, 32, 0, 45, 0, 0, 11, 9, 0, 32, 0, 32, 1, 58, 0, 0, 11, 4, 0, 63, 0, 11, 6, 0, 32,
    0, 64, 0, 11,
]));
const newInstance = m => new WebAssembly.Instance(module, { env: { m } }).exports;

{
    const m = new WebAssembly.Memory({ initial: 1 });
    const a = newInstance(m);
    const b = newInstance(m);
    let { buffer } = m;

    const checkGrown = (pages, who) => {
        assert.eq(buffer.byteLength, 0, `${who} grows: the old buffer is detached`);
        assert.eq(m.buffer.byteLength, pages * 65536, `${who} grows: JS sees it`);
        assert.eq(a.size(), pages, `${who} grows: the first instance sees it`);
        assert.eq(b.size(), pages, `${who} grows: the second instance sees it`);

        const last = pages * 65536 - 1;

        b.store(last, pages);
        assert.eq(a.load(last), pages, `${who} grows: the new pages are shared`);
        assert.eq(new Uint8Array(m.buffer)[last], pages, `${who} grows: also with JS`);
        assert.eq(a.load(0), 42, `${who} grows: the contents are kept`);
        ({ buffer } = m);
    };

    a.store(0, 42);
    assert.eq(a.grow(1), 1);
    checkGrown(2, 'the first instance');
    assert.eq(b.grow(2), 2);
    checkGrown(4, 'the second instance');
    // Far enough that the memory usually has to move.
    assert.eq(m.grow(100), 4);
    checkGrown(104, 'JS');
}

// The limit is that of the Memory. The module doesn't declare one.
{
    const m = new WebAssembly.Memory({ initial: 1, maximum: 3 });
    const a = newInstance(m);
    const { buffer } = m;

    assert.eq(a.grow(3), -1, 'an instance cannot grow it beyond the maximum');
    assert.throws(() => m.grow(3), RangeError, 'and JS neither');
    assert.is(m.buffer, buffer, 'the buffer is still the same');
    assert.eq(buffer.byteLength, 65536, 'and not detached');
    assert.eq(a.grow(2), 1, 'up to the maximum it works');
    assert.eq(m.buffer.byteLength, 3 * 65536);
}

// An instance that runs while another one grows the memory continues with the new size.
{
    // (module (import "env" "f" (func $f))
    //         (import "env" "m" (memory 1))
    //         (func $start
    //             (call $f)
    //             (i32.store8 (i32.const 0) (i32.add (i32.load8_u (i32.const 0)) (i32.const 1))))
    //         (start $start))
    const calling = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 4, 1, 96, 0, 0,
        2, 18, 2, 3, 101, 110, 118, 1, 102, 0, 0, 3, 101, 110, 118, 1, 109, 2, 0, 1,
        3, 2, 1, 0,
        8, 1, 1,
        10, 19, 1, 17, 0, 16, 0, 65, 0, 65, 0, 45, 0, 0, 65, 1, 106, 58, 0, 0, 11,
    ]));
    const m = new WebAssembly.Memory({ initial: 1 });
    const a = newInstance(m);
    const view = new Uint8Array(m.buffer);

    view[0] = 1;
    new WebAssembly.Instance(calling, { env: { m, f() {
        a.grow(500);
        assert.eq(view.length, 0, 'the view is detached at once');
        a.store(0, 10);
    } } });
    assert.eq(a.load(0), 11, 'the outer instance writes to the memory where it is now');
}

// A Memory without pages has no address yet.
{
    // (module (import "env" "m" (memory 0))
    //         (func (export "load") (param i32) (result i32) (i32.load8_u (local.get 0)))
    //         (func (export "grow") (param i32) (result i32) (memory.grow (local.get 0))))
    const empty = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 6, 1, 96, 1, 127, 1, 127,
        2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 0,
        3, 3, 2, 0, 0,
        7, 15, 2, 4, 108, 111, 97, 100, 0, 0, 4, 103, 114, 111, 119, 0, 1,
        10, 16, 2, 7, 0, 32, 0, 45, 0, 0, 11, 6, 0, 32, 0, 64, 0, 11,
    ]));
    const m = new WebAssembly.Memory({ initial: 0 });
    const { buffer } = m;
    const a = new WebAssembly.Instance(empty, { env: { m } }).exports;

    assert.eq(buffer.byteLength, 0);
    assert.is(m.buffer, buffer);
    assert.throws(() => a.load(0), WebAssembly.RuntimeError, 'there is nothing to read');
    assert.eq(a.grow(1), 0);
    assert.isNot(m.buffer, buffer);
    new Uint8Array(m.buffer)[1] = 3;
    assert.eq(a.load(1), 3);
}
