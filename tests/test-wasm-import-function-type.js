// A function of another instance has to be of the type that the module declares for the import.
// Anything else is a LinkError, as in Node.js (NJS-475).

import assert from 'neko:assert';

const { Instance, LinkError, Module } = WebAssembly;

// (module (func (export "add") (param i32 i32) (result i32) (i32.add (local.get 0) (local.get 1))))
const adder = new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 7, 1, 96, 2, 127, 127, 1, 127,
    3, 2, 1, 0,
    7, 7, 1, 3, 97, 100, 100, 0, 0,
    10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11,
]));

// (module (import "e" "add" (func $add (param i32) (result i32)))
//         (func (export "call") (result i32) (call $add (i32.const 5))))
const caller = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 10, 2, 96, 1, 127, 1, 127, 96, 0, 1, 127,
    2, 9, 1, 1, 101, 3, 97, 100, 100, 0, 0,
    3, 2, 1, 1,
    7, 8, 1, 4, 99, 97, 108, 108, 0, 1,
    10, 8, 1, 6, 0, 65, 5, 16, 0, 11,
]);

const { add } = new Instance(adder).exports;

// The example of NJS-475.
{
    assert.throws(() => new Instance(new Module(caller), { e: { add } }), LinkError);
    assert.throws(() => new Instance(new Module(caller), { e: { add } }),
        /#e#add: imported function does not match the expected type$/);

    const error = await WebAssembly.instantiate(caller, { e: { add } }).catch(e => e);

    assert.ok(error instanceof LinkError, 'instantiate() rejects');
    assert.eq(new Instance(new Module(caller), { e: { add: x => add(x, 2) } }).exports.call(), 7,
        'a JS function around it has no type');
    assert.eq(add(2, 3), 5);
}

const types = { i32: 127, i64: 126, f32: 125, f64: 124, funcref: 112, externref: 111 };
const signature = ([ params, results ]) => [
    96, params.length, ...params.map(t => types[t]), results.length, ...results.map(t => types[t]),
];
const section = (id, ...content) => [ id, content.length, ...content ];

// (module (table (export "t") 1 funcref)
//         (func (export "f") SIGNATURE (unreachable))
//         (func $hidden SIGNATURE (unreachable))
//         (elem (i32.const 0) func $hidden))
const definerOf = type => new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, 1, ...signature(type)),
    3, 3, 2, 0, 0,
    4, 4, 1, 112, 0, 1,
    7, 9, 2, 1, 116, 1, 0, 1, 102, 0, 0,
    9, 7, 1, 0, 65, 0, 11, 1, 1,
    10, 9, 2, 3, 0, 0, 11, 3, 0, 0, 11,
]));

// The types of the two modules have different indices.
//
// (module (type (func (param i32 i32 i32)))
//         (import "e" "f0" (func $f0 SIGNATURE0)) (export "f0" (func $f0))
//         (import "e" "f1" (func $f1 SIGNATURE1)) (export "f1" (func $f1)) ...)
const importerOf = (...declared) => new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, declared.length + 1, 96, 3, 127, 127, 127, 0, ...declared.flatMap(signature)),
    ...section(2, declared.length, ...declared.flatMap((_, i) => [ 1, 101, 2, 102, 48 + i, 0, i + 1 ])),
    ...section(7, declared.length, ...declared.flatMap((_, i) => [ 2, 102, 48 + i, 0, i ])),
]));

const signatures = [
    [ [], [] ],
    [ [ 'i32' ], [] ],
    [ [ 'i32', 'i32' ], [] ],
    [ [], [ 'i32' ] ],
    [ [], [ 'i32', 'i32' ] ],
    [ [ 'i32' ], [ 'i32' ] ],
    [ [ 'i64' ], [ 'i32' ] ],
    [ [ 'i32' ], [ 'i64' ] ],
    [ [ 'f32' ], [ 'i32' ] ],
    [ [ 'i32' ], [ 'f64' ] ],
    [ [ 'i32', 'i64' ], [] ],
    [ [ 'i64', 'i32' ], [] ],
    [ [], [ 'i32', 'i64' ] ],
    [ [], [ 'i64', 'i32' ] ],
    [ [ 'externref' ], [] ],
    [ [ 'funcref' ], [] ],
    [ [], [ 'externref' ] ],
    [ [], [ 'funcref' ] ],
];

for (const actual of signatures) {
    const { f, t } = new Instance(definerOf(actual)).exports;
    // A JS function gets a type when an instance imports it, and keeps that in other instances.
    const fromJS = new Instance(importerOf(actual), { e: { f0: () => {} } }).exports.f0;
    const functions = {
        'an export': f,
        'a function that is not exported': t.get(0),
        'a JS function that an instance exports': fromJS,
        'the same through another instance': new Instance(importerOf(actual), { e: { f0: fromJS } }).exports.f0,
    };

    for (const declared of signatures) {
        const module = importerOf(declared);
        const what = `${JSON.stringify(actual)} for ${JSON.stringify(declared)}`;

        for (const [ name, f0 ] of Object.entries(functions)) {
            if (actual === declared) {
                assert.is(new Instance(module, { e: { f0 } }).exports.f0, f0, `${name}, ${what}`);
            } else {
                assert.throws(() => new Instance(module, { e: { f0 } }), LinkError, `${name}, ${what}`);
            }
        }

        // These are JS functions, which fit every type.
        for (const f0 of [ () => {}, f.bind(null), new Proxy(f, {}) ]) {
            assert.isNot(new Instance(module, { e: { f0 } }).exports.f0, f0);
        }
    }
}

// Each import of a module is checked against its own declaration.
{
    const one = [ [ 'i32' ], [ 'i32' ] ];
    const two = [ [ 'i32', 'i32' ], [ 'i32' ] ];
    const js = () => 1;

    assert.eq(new Instance(importerOf(two, two), { e: { f0: add, f1: add } }).exports.f1(2, 3), 5);
    assert.eq(new Instance(importerOf(one, two), { e: { f0: js, f1: add } }).exports.f1(2, 3), 5);
    assert.throws(() => new Instance(importerOf(one, two), { e: { f0: add, f1: js } }), /#e#f0: /);
    assert.throws(() => new Instance(importerOf(two, one), { e: { f0: add, f1: add } }), /#e#f1: /);
}

// The start function doesn't run, and the module can still be linked to the right function.
{
    // (module (import "e" "start" (func $start))
    //         (import "e" "f" (func (param i32) (result i32)))
    //         (start $start))
    const starts = new Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 9, 2, 96, 0, 0, 96, 1, 127, 1, 127,
        2, 17, 2, 1, 101, 5, 115, 116, 97, 114, 116, 0, 0, 1, 101, 1, 102, 0, 1,
        8, 1, 0,
    ]));
    let runs = 0;
    const start = () => runs++;

    assert.throws(() => new Instance(starts, { e: { start, f: add } }), LinkError);
    assert.eq(runs, 0);
    assert.ok(new Instance(starts, { e: { start, f: x => x } }));
    assert.eq(runs, 1);
}
