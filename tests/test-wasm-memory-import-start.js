// A start function already uses the Memory that is imported, so JS sees what it
// writes while it runs, and afterwards even if it fails (NJS-86).

import assert from 'neko:assert';

// It adds 1 to the first byte, grows the memory, calls f and adds 1 again.
// (module (import "env" "f" (func $f))
//         (import "env" "m" (memory 1))
//         (func $start
//             (i32.store8 (i32.const 0) (i32.add (i32.load8_u (i32.const 0)) (i32.const 1)))
//             (drop (memory.grow (i32.const 1)))
//             (call $f)
//             (i32.store8 (i32.const 0) (i32.add (i32.load8_u (i32.const 0)) (i32.const 1))))
//         (start $start))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 18, 2, 3, 101, 110, 118, 1, 102, 0, 0, 3, 101, 110, 118, 1, 109, 2, 0, 1,
    3, 2, 1, 0,
    8, 1, 1,
    10, 37, 1, 35, 0, 65, 0, 65, 0, 45, 0, 0, 65, 1, 106, 58, 0, 0, 65, 1, 64, 0, 26, 16, 0, 65, 0, 65,
    0, 45, 0, 0, 65, 1, 106, 58, 0, 0, 11,
]));
const firstByte = m => new Uint8Array(m.buffer)[0];
const newMemory = value => {
    const m = new WebAssembly.Memory({ initial: 1 });

    new Uint8Array(m.buffer)[0] = value;

    return m;
};

{
    const m = newMemory(5);
    const { buffer } = m;
    let seen;

    new WebAssembly.Instance(module, { env: { m, f() {
        seen = [ buffer.byteLength, m.buffer.byteLength, firstByte(m) ];
        new Uint8Array(m.buffer)[0] = 40;
    } } });
    assert.eq(seen, [ 0, 2 * 65536, 6 ], 'JS sees the new size and contents while the start function runs');
    assert.eq(firstByte(m), 41, 'the start function sees what JS wrote');
}

{
    const m = newMemory(5);
    const { buffer } = m;
    const error = new RangeError('from f');

    try {
        new WebAssembly.Instance(module, { env: { m, f() {
            throw error;
        } } });
        assert.fail('should have thrown');
    } catch (e) {
        assert.is(e, error, 'the error of the import is thrown');
    }

    assert.eq(buffer.byteLength, 0, 'the memory has grown');
    assert.eq(m.buffer.byteLength, 2 * 65536);
    assert.eq(firstByte(m), 6, 'what was written before the error stays');
}

{
    // (module (import "env" "m" (memory 1))
    //         (func $start
    //             (i32.store8 (i32.const 0) (i32.add (i32.load8_u (i32.const 0)) (i32.const 1)))
    //             (drop (memory.grow (i32.const 1)))
    //             unreachable)
    //         (start $start))
    const trap = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 4, 1, 96, 0, 0,
        2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 1,
        3, 2, 1, 0,
        8, 1, 0,
        10, 23, 1, 21, 0, 65, 0, 65, 0, 45, 0, 0, 65, 1, 106, 58, 0, 0, 65, 1, 64, 0, 26, 0, 11,
    ]));
    const m = newMemory(5);
    const { buffer } = m;

    assert.throws(() => new WebAssembly.Instance(trap, { env: { m } }));
    assert.eq(buffer.byteLength, 0, 'no JS code ran since the memory grew, and the old buffer is detached');
    assert.eq(m.buffer.byteLength, 2 * 65536);
    assert.eq(firstByte(m), 6, 'what was written before the trap stays');

    // The instance that failed is gone, and the Memory still works.
    new WebAssembly.Instance(module, { env: { m, f() {} } });
    assert.eq(firstByte(m), 8, 'the Memory can be imported again');
}

// A data segment that doesn't fit makes the instantiation fail, too.
{
    // (module (import "env" "m" (memory 1))
    //         (data (i32.const 0) "\09")
    //         (data (i32.const 65536) "\09"))
    const outside = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 1,
        11, 15, 2, 0, 65, 0, 11, 1, 9, 0, 65, 128, 128, 4, 11, 1, 9,
    ]));
    const m = newMemory(5);

    assert.throws(() => new WebAssembly.Instance(outside, { env: { m } }));
    assert.eq(firstByte(m), 9, 'the segments before it are written');
}

// The start function of one instance creates another instance of the same module.
{
    const outer = newMemory(5);
    const inner = newMemory(100);

    new WebAssembly.Instance(module, { env: { m: outer, f() {
        new WebAssembly.Instance(module, { env: { m: inner, f() {} } });
    } } });
    assert.eq(firstByte(outer), 7, 'the outer instance keeps its own Memory');
    assert.eq(firstByte(inner), 102, 'the inner instance has the other one');
}
