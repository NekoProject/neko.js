// A module uses the Memory that it imports instead of a copy, so JS and every
// instance that imports it read and write the same bytes (NJS-86).

import assert from 'neko:assert';

// (module (import "env" "m" (memory 1))
//         (func (export "load") (param i32) (result i32) (i32.load8_u (local.get 0)))
//         (func (export "store") (param i32 i32) (i32.store8 (local.get 0) (local.get 1))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 11, 2, 96, 1, 127, 1, 127, 96, 2, 127, 127, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 1,
    3, 3, 2, 0, 1,
    7, 16, 2, 4, 108, 111, 97, 100, 0, 0, 5, 115, 116, 111, 114, 101, 0, 1,
    10, 19, 2, 7, 0, 32, 0, 45, 0, 0, 11, 9, 0, 32, 0, 32, 1, 58, 0, 0, 11,
]));
const newInstance = m => new WebAssembly.Instance(module, { env: { m } }).exports;

{
    const m = new WebAssembly.Memory({ initial: 1 });
    const { buffer } = m;
    const view = new Uint8Array(buffer);

    view[0] = 42;

    const a = newInstance(m);

    assert.eq(a.load(0), 42, 'the module reads what JS wrote before the import');
    assert.eq(view[0], 42, 'importing the Memory keeps its contents');
    assert.is(m.buffer, buffer, 'importing the Memory keeps its buffer');

    const b = newInstance(m);

    view[0] = 17;
    assert.eq(a.load(0), 17, 'the first instance reads what JS writes through the old view');
    assert.eq(b.load(0), 17, 'and so does the second one');

    a.store(65535, 5);
    assert.eq(b.load(65535), 5, 'an instance reads what the other one writes');
    assert.eq(view[65535], 5, 'and so does JS');
}

{
    const m = new WebAssembly.Memory({ initial: 16 });

    newInstance(m);
    assert.eq(m.buffer.byteLength, 16 * 65536, 'the Memory keeps its size, whatever the module declares');
}

{
    const other = new WebAssembly.Memory({ initial: 1 });
    const m = new WebAssembly.Memory({ initial: 1 });
    const a = newInstance(m);

    newInstance(other).store(0, 9);
    assert.eq(a.load(0), 0, 'instances with different Memories do not share');
}

// The name of the import doesn't matter.
{
    // (module (import "js" "mem" (memory 1))
    //         (func (export "load") (param i32) (result i32) (i32.load8_u (local.get 0))))
    const named = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 6, 1, 96, 1, 127, 1, 127,
        2, 11, 1, 2, 106, 115, 3, 109, 101, 109, 2, 0, 1,
        3, 2, 1, 0,
        7, 8, 1, 4, 108, 111, 97, 100, 0, 0,
        10, 9, 1, 7, 0, 32, 0, 45, 0, 0, 11,
    ]));
    const mem = new WebAssembly.Memory({ initial: 1 });

    new Uint8Array(mem.buffer)[3] = 7;
    assert.eq(new WebAssembly.Instance(named, { js: { mem } }).exports.load(3), 7, 'a module other than env');
}

// Data segments overwrite only their own range.
{
    // (module (import "env" "m" (memory 1))
    //         (data (i32.const 2) "\09\08"))
    const data = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 1,
        11, 8, 1, 0, 65, 2, 11, 2, 9, 8,
    ]));
    const m = new WebAssembly.Memory({ initial: 1 });
    const view = new Uint8Array(m.buffer);

    view.fill(1, 0, 6);
    new WebAssembly.Instance(data, { env: { m } });
    assert.eq([ ...view.subarray(0, 6) ], [ 1, 1, 9, 8, 1, 1 ], 'the rest of the Memory is kept');
}
