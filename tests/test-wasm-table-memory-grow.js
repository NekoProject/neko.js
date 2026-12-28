// A call that goes from one instance to another one through a table can grow the memory of
// each. JS that runs after that must not see the old memory of either (NJS-89).

import assert from 'neko:assert';

const { Instance, Table } = WebAssembly;

// (module (type $nothing (func))
//         (import "env" "t" (table $t 2 funcref))
//         (import "env" "f" (func $f (type $nothing)))
//         (memory (export "m") 1)
//         (func (export "grow") (type $nothing)
//             (drop (memory.grow (i32.const 1))))
//         (func (export "growAndCallJS") (type $nothing)
//             (drop (memory.grow (i32.const 1)))
//             (call $f))
//         (func (export "callJSAndGrow") (type $nothing)
//             (call $f)
//             (drop (memory.grow (i32.const 1))))
//         (func (export "growAndCall") (param i32)
//             (drop (memory.grow (i32.const 1)))
//             (call_indirect $t (type $nothing) (local.get 0))
//             (i32.store8 (i32.const 65536) (i32.const 7)))
//         (func (export "growAndTrap") (type $nothing)
//             (drop (memory.grow (i32.const 1)))
//             (unreachable)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 1, 127, 0,
    2, 19, 2, 3, 101, 110, 118, 1, 116, 1, 112, 0, 2, 3, 101, 110, 118, 1, 102, 0, 0,
    3, 6, 5, 0, 0, 0, 1, 0,
    5, 3, 1, 0, 1,
    7, 72, 6, 1, 109, 2, 0, 4, 103, 114, 111, 119, 0, 1, 13, 103, 114, 111, 119, 65, 110, 100, 67, 97,
    108, 108, 74, 83, 0, 2, 13, 99, 97, 108, 108, 74, 83, 65, 110, 100, 71, 114, 111, 119, 0, 3, 11,
    103, 114, 111, 119, 65, 110, 100, 67, 97, 108, 108, 0, 4, 11, 103, 114, 111, 119, 65, 110, 100, 84,
    114, 97, 112, 0, 5,
    10, 60, 5, 7, 0, 65, 1, 64, 0, 26, 11, 9, 0, 65, 1, 64, 0, 26, 16, 0, 11, 9, 0, 16, 0, 65, 1, 64, 0,
    26, 11, 21, 0, 65, 1, 64, 0, 26, 32, 0, 17, 0, 0, 65, 128, 128, 4, 65, 7, 58, 0, 0, 11, 8, 0, 65, 1,
    64, 0, 26, 0, 11,
]));

const t = new Table({ element: 'anyfunc', initial: 2 });
let f = () => {};
const newInstance = () => new Instance(module, { env: { t, f: () => f() } }).exports;
const pages = view => view.length / 65536;

function check(func, onCall) {
    const a = newInstance();
    const b = newInstance();
    const oldA = new Uint8Array(a.m.buffer);
    const oldB = new Uint8Array(b.m.buffer);
    let calls = 0;

    t.set(0, b[func]);
    f = () => {
        calls++;
        onCall(a, b, oldA, oldB);
    };

    try {
        a.growAndCall(0);
        assert.ok(func !== 'growAndTrap');
    } catch (e) {
        assert.ok(func === 'growAndTrap' && e instanceof WebAssembly.RuntimeError, `${func}: ${e.message}`);
    }

    assert.eq([ pages(oldA), pages(oldB) ], [ 0, 0 ], `${func}: the old views are detached afterwards`);
    assert.eq(a.m.buffer.byteLength, 2 * 65536, func);

    return { a, b, calls };
}

{
    const { a, b, calls } = check('grow', () => {});

    assert.eq(calls, 0);
    assert.eq(new Uint8Array(a.m.buffer)[65536], 7, 'A still uses its own memory after the call');
    assert.eq(new Uint8Array(b.m.buffer)[65536], 0);
}

{
    const { calls } = check('growAndCallJS', (a, b, oldA, oldB) => {
        assert.eq([ pages(oldA), pages(oldB) ], [ 0, 0 ], 'both views are detached when B calls JS');
        assert.eq([ a.m.buffer.byteLength, b.m.buffer.byteLength ], [ 2 * 65536, 2 * 65536 ]);
    });

    assert.eq(calls, 1);
}

// JS that is called in the middle gets new views, which B then makes old again.
{
    let view;
    const { b } = check('callJSAndGrow', (a, b, oldA, oldB) => {
        assert.eq([ pages(oldA), pages(oldB) ], [ 0, 1 ], 'only A has grown when B calls JS');
        view = new Uint8Array(b.m.buffer);
        b.grow();
        assert.eq(pages(view), 0, 'JS calls B, which grows its memory while B is running');
        view = new Uint8Array(b.m.buffer);
        assert.eq(pages(view), 2);
    });

    assert.eq(pages(view), 0, 'the view that JS got in the middle');
    assert.eq(b.m.buffer.byteLength, 3 * 65536);
}

check('growAndTrap', () => {});
