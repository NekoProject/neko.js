// A reference that an imported JS function returns stays valid for as long as the running
// WebAssembly code can have it, also if nothing else refers to the value. After that, it can be
// collected (NJS-501).

import assert from 'neko:assert';

const { Instance } = WebAssembly;

// (module (import "env" "giveValue" (func $giveValue (result externref)))
//         (import "env" "giveFunc" (func $giveFunc (result funcref)))
//         (import "env" "giveAll" (func $giveAll (result externref funcref i32 externref)))
//         (import "env" "js" (func $js))
//         (func (export "holdValue") (result externref) (local $value externref)
//             (local.set $value (call $giveValue))
//             (call $js)
//             (local.get $value))
//         (func (export "holdFunc") (result funcref) (local $func funcref)
//             (local.set $func (call $giveFunc))
//             (call $js)
//             (local.get $func))
//         (func (export "holdAll") (result externref funcref i32 externref)
//             (call $giveAll)
//             (call $js))
//         (func (export "dropValue") (drop (call $giveValue))))
const holder = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 19, 4, 96, 0, 1, 111, 96, 0, 1, 112, 96, 0, 4, 111, 112, 127, 111, 96, 0, 0,
    2, 55, 4, 3, 101, 110, 118, 9, 103, 105, 118, 101, 86, 97, 108, 117, 101, 0, 0, 3, 101, 110, 118, 8,
    103, 105, 118, 101, 70, 117, 110, 99, 0, 1, 3, 101, 110, 118, 7, 103, 105, 118, 101, 65, 108, 108,
    0, 2, 3, 101, 110, 118, 2, 106, 115, 0, 3,
    3, 5, 4, 0, 1, 2, 3,
    7, 46, 4, 9, 104, 111, 108, 100, 86, 97, 108, 117, 101, 0, 4, 8, 104, 111, 108, 100, 70, 117, 110,
    99, 0, 5, 7, 104, 111, 108, 100, 65, 108, 108, 0, 6, 9, 100, 114, 111, 112, 86, 97, 108, 117, 101,
    0, 7,
    10, 40, 4, 12, 1, 1, 111, 16, 0, 33, 0, 16, 3, 32, 0, 11, 12, 1, 1, 112, 16, 1, 33, 0, 16, 3, 32, 0,
    11, 6, 0, 16, 2, 16, 3, 11, 5, 0, 16, 0, 26, 11,
]));
// The memory shows whether the instance is still there. A WeakRef to the function that it
// imports tells whether it's gone.
// (module (import "env" "js" (func))
//         (memory 1)
//         (data (i32.const 0) "\4b")
//         (func (export "f") (result i32) (i32.add (i32.const 2) (i32.load8_u (i32.const 0)))))
const maker = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 0, 1, 127,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 2, 1, 1,
    5, 3, 1, 0, 1,
    7, 5, 1, 1, 102, 0, 1,
    10, 12, 1, 10, 0, 65, 2, 65, 0, 45, 0, 0, 106, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 75,
]));
// Its functions get the references of those that are gone, and must not be mistaken for them.
// (module (memory 1)
//         (func (result i32) (i32.const 0))
//         (func (result i32) (i32.const 0)))
const junk = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 3, 2, 0, 0,
    5, 3, 1, 0, 1,
    10, 11, 2, 4, 0, 65, 0, 11, 4, 0, 65, 0, 11,
]));
let refs = [];

function newValue() {
    const value = { n: refs.length };

    refs.push(new WeakRef(value));

    return value;
}

function newFunc() {
    const imported = () => {};

    refs.push(new WeakRef(imported));

    return new Instance(maker, { env: { js: imported } }).exports.f;
}

// Its values take the place of those that were freed too early. The first ones take the low
// references: the stack is searched for the number of a reference, and constants are small.
// A Table that no instance has would keep them in JS.
// (module (table (export "others") 100 externref))
const owner = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    4, 4, 1, 111, 0, 100,
    7, 10, 1, 6, 111, 116, 104, 101, 114, 115, 1, 0,
]));
const { others } = new Instance(owner).exports;

for (let i = 0; i < others.length; i++) {
    others.set(i, { other: i });
}

function collect() {
    neko.engine.gc.run();
    for (let i = 0; i < 10; i++) {
        others.grow(1, { other: i });
        new Instance(junk);
    }
}

async function assertGone(message) {
    for (let i = 0; i < 3; i++) {
        // A WeakRef keeps its target until the current job ends.
        await new Promise(resolve => setTimeout(resolve));
        neko.engine.gc.run();
    }

    assert.ok(refs.length > 0, message);
    assert.eq(refs.filter(ref => ref.deref() !== undefined).length, 0, message);
    refs = [];
}

// In functions of their own, because the variables of a module keep what they refer to.

(function inLocals() {
    const { exports } = new Instance(holder, { env: {
        giveValue: newValue,
        giveFunc: newFunc,
        giveAll() {},
        js: collect,
    } });

    assert.eq(exports.holdValue().n, 0);
    assert.eq(exports.holdFunc()(), 77);
})();
await assertGone('after the calls');

(function inNestedCalls() {
    let depth = 0;
    const { exports } = new Instance(holder, { env: {
        giveValue: newValue,
        giveFunc: newFunc,
        giveAll() {},
        js() {
            collect();
            if (depth < 4) {
                check();
            }
            // The calls further in have returned, and those further out still wait.
            collect();
        },
    } });

    function check() {
        depth++;

        const expected = refs.length;

        assert.eq(exports.holdValue().n, expected);
        assert.eq(exports.holdFunc()(), 77);
        depth--;
    }

    check();
})();
await assertGone('after nested calls');

(function inSeveralResults() {
    const { exports } = new Instance(holder, { env: {
        giveValue: newValue,
        giveFunc: newFunc,
        // Nothing but the module has the first two when the third one is converted.
        * giveAll() {
            yield newValue();
            yield newFunc();
            yield { valueOf: convert };
            yield newValue();
        },
        js: collect,
    } });

    function convert() {
        // So many that the references which are no longer in use are looked for.
        for (let i = 0; i < 300; i++) {
            exports.dropValue();
        }
        collect();

        return 5;
    }

    const first = refs.length;
    const [ value, func, number, last ] = exports.holdAll();

    assert.eq(value.n, first);
    assert.eq(func(), 77);
    assert.eq(number, 5);
    assert.eq(last.n, first + 2);
})();
await assertGone('after a call with several results');

(function inFailedCalls() {
    let third;
    const error = new RangeError('stop');
    const { exports } = new Instance(holder, { env: {
        giveValue: newValue,
        giveFunc: newFunc,
        giveAll: () => [ newValue(), newFunc(), third, newValue() ],
        js() {
            throw error;
        },
    } });
    const throws = name => {
        try {
            exports[name]();
        } catch (e) {
            return e;
        }

        return undefined;
    };

    for (const name of [ 'holdValue', 'holdFunc', 'holdAll' ]) {
        assert.is(throws(name), error, `${name}() while the module has the results`);
    }

    third = {
        valueOf() {
            collect();
            throw error;
        },
    };
    assert.is(throws('holdAll'), error, 'a result cannot be converted');

    third = 1n;
    assert.ok(throws('holdAll') instanceof TypeError, 'a result has the wrong type');
})();
await assertGone('after failed calls');
