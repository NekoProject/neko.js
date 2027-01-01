// An exported function takes every argument and returns every result, no matter how many the
// module declares (NJS-430).

import assert from 'neko:assert';

const encoder = new TextEncoder();

function unsigned(n) {
    const bytes = [];

    for (; n > 127; n >>>= 7) {
        bytes.push(n & 127 | 128);
    }

    return [ ...bytes, n ];
}

const vector = items => [ ...unsigned(items.length), ...items.flat() ];

const section = (id, items) => {
    const bytes = vector(items);

    return [ id, ...unsigned(bytes.length), ...bytes ];
};

const name = s => vector([ ...encoder.encode(s) ]);

const nop = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array([
    // (module (func (export "nop")))
    0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 7, 7, 1, 3, 110, 111, 112, 0, 0, 10, 4, 1, 2, 0, 11,
]))).exports.nop;

// The type, the initial value of a global and argument n. All numbers differ, and an i64 needs
// more than 32 bits.
const kinds = [
    n => [ 127, [ 65, 0 ], -1 - n ],
    n => [ 126, [ 66, 0 ], 2n ** 40n + BigInt(n) ],
    n => [ 125, [ 67, 0, 0, 0, 0 ], n + 0.5 ],
    n => [ 124, [ 68, 0, 0, 0, 0, 0, 0, 0, 0 ], n + 0.1 ],
    n => [ 111, [ 208, 111 ], { n } ],
    n => [ 112, [ 208, 112 ], n % 4 ? nop : null ],
];
const mixed = (count, kindCount) => Array.from({ length: count }, (_, n) => kinds[n % kindCount](n));

// (module
//   (import "env" "reverse" (func $imported (param T0 ... Tn) (result Tn ... T0)))  ;; if `isImporter`
//   (table (export "table") 1 funcref)
//   (global (export "0") (mut T0) ...) (global (export "1") (mut T1) ...) ...
//   (func (export "set") (param T0 T1 ...) (global.set 0 (local.get 0)) ...)
//   (func (export "get") (result T0 T1 ...) (global.get 0) (global.get 1) ...)
//   (func (export "reverse") (param T0 ... Tn) (result Tn ... T0) (local.get n) ... (local.get 0))
//   (func (export "trap") (param T0 ... Tn) (result Tn ... T0) (unreachable))
//   (func $hidden (param T0 ... Tn) (result Tn ... T0) (local.get n) ... (local.get 0))
//   (elem (i32.const 0) func $hidden))
//
// An importer has (call $imported (local.get 0) ... (local.get n)) in "reverse" instead.
function build(values, isImporter) {
    const types = values.map(([ type ]) => type);
    const params = vector(types);
    const results = vector(types.toReversed());
    const each = code => values.map((_, n) => code(unsigned(n)));
    const locals = each(n => [ 32, ...n ]);
    const reversed = locals.toReversed().flat();
    const first = isImporter ? 1 : 0;
    const func = code => [ ...unsigned(code.length + 2), 0, ...code, 11 ];

    return new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, [ [ 96, ...params, 0 ], [ 96, 0, ...params ], [ 96, ...params, ...results ] ]),
        ...isImporter ? section(2, [ [ ...name('env'), ...name('reverse'), 0, 2 ] ]) : [],
        ...section(3, [ 0, 1, 2, 2, 2 ]),
        ...section(4, [ [ 112, 0, 1 ] ]),
        ...section(6, values.map(([ type, initial ]) => [ type, 1, ...initial, 11 ])),
        ...section(7, [
            ...[ 'set', 'get', 'reverse', 'trap' ].map((s, n) => [ ...name(s), 0, first + n ]),
            [ ...name('table'), 1, 0 ],
            ...values.map((_, n) => [ ...name(String(n)), 3, ...unsigned(n) ]),
        ]),
        ...section(9, [ [ 0, 65, 0, 11, 1, first + 4 ] ]),
        ...section(10, [
            func(each(n => [ 32, ...n, 36, ...n ]).flat()),
            func(each(n => [ 35, ...n ]).flat()),
            func(isImporter ? [ ...locals.flat(), 16, 0 ] : reversed),
            func([ 0 ]),
            func(reversed),
        ]),
    ]));
}

function assertValues(actual, expected, what) {
    assert.ok(Array.isArray(actual), `${what} is an array`);
    assert.eq(actual.length, expected.length, `length of ${what}`);

    for (let n = 0; n < expected.length; n++) {
        assert.is(actual[n], expected[n], `value ${n} of ${what}`);
    }
}

function thrownBy(fn) {
    try {
        fn();
    } catch (e) {
        return e;
    }

    assert.fail('nothing was thrown');
}

// 1000 is the most that Node.js allows.
for (const count of [ 4, 5, 16, 17, 33, 200, 1000 ]) {
    const values = mixed(count, kinds.length);
    const args = values.map(([ , , value ]) => value);
    const { exports } = new WebAssembly.Instance(build(values, false));
    const globals = () => args.map((_, n) => exports[n].value);

    assert.is(exports.set(...args), undefined);
    assertValues(globals(), args, `the ${count} arguments`);
    assertValues(exports.get(), args, `${count} results`);

    const reversed = args.toReversed();

    for (let call = 0; call < 3; call++) {
        assertValues(exports.reverse(...args), reversed, `${count} arguments and results`);
    }

    assertValues(exports.reverse(...args, 1, {}), reversed, `${count} results with more arguments`);
    assertValues(exports.table.get(0)(...args), reversed, `${count} results of a function in a table`);

    // Imported functions with externref or funcref aren't supported.
    const numbers = mixed(count, 4);
    const numericArgs = numbers.map(([ , , value ]) => value);
    const { reverse } = new WebAssembly.Instance(build(numbers, false)).exports;
    const importer = new WebAssembly.Instance(build(numbers, true), { env: { reverse } });

    assertValues(importer.exports.reverse(...numericArgs), numericArgs.toReversed(),
        `${count} results of another instance`);

    assert.ok(thrownBy(() => exports.trap(...args)) instanceof WebAssembly.RuntimeError);

    // The last argument that is an i32 calls the function again, and then throws.
    const last = Math.floor((count - 1) / kinds.length) * kinds.length;
    const error = new RangeError('stop');
    let inner;

    const convert = () => {
        inner = exports.reverse(...args);

        return args[last];
    };

    assertValues(exports.reverse(...args.with(last, { valueOf: convert })), reversed,
        `${count} results of an outer call`);
    assertValues(inner, reversed, `${count} results of an inner call`);
    assert.is(thrownBy(() => exports.reverse(...args.with(last, {
        valueOf() {
            throw error;
        },
    }))), error);

    // Only the first argument, the others are missing.
    const pairs = Array.from({ length: count }, (_, n) => kinds[n % 2 ? 0 : 4](n));
    const { reverse: reversePairs } = new WebAssembly.Instance(build(pairs, false)).exports;
    const expected = pairs.map((_, n) => n % 2 ? 0 : undefined);

    expected[0] = pairs[0][2];
    assertValues(reversePairs(expected[0]), expected.toReversed(), `${count} results without the arguments`);
}
