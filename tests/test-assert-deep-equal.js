import assert from 'neko:assert';


// The results are those of deepStrictEqual() in Node.js 24, except for the last group.
const bytes = (...values) => Uint8Array.from(values).buffer;
const shared = (...values) => {
    const buffer = new SharedArrayBuffer(values.length);

    new Uint8Array(buffer).set(values);

    return buffer;
};
const symbol = Symbol('key');

class Point {
    constructor(x) {
        this.x = x;
    }

    toString() {
        return 'Point';
    }
}

class SubMap extends Map {}

const cyclic = {
    object: value => {
        const object = { value };

        object.self = object;

        return object;
    },
    array: value => {
        const array = [ value ];

        array.push(array);

        return array;
    },
    map: value => {
        const map = new Map([ [ 'value', value ] ]);

        return map.set('self', map);
    },
    set: value => {
        const set = new Set([ value ]);

        return set.add(set);
    }
};

const different = {
    'Map size': [ new Map([ [ 1, 2 ] ]), new Map() ],
    'Map value': [ new Map([ [ 1, 2 ] ]), new Map([ [ 1, 3 ] ]) ],
    'Map key': [ new Map([ [ 1, undefined ] ]), new Map([ [ 2, undefined ] ]) ],
    'Map values of object keys': [ new Map([ [ { a: 1 }, 1 ], [ {}, 2 ] ]), new Map([ [ { a: 1 }, 2 ], [ {}, 1 ] ]) ],
    'Map in an object': [ { map: new Map([ [ 1, 2 ] ]) }, { map: new Map() } ],
    'Map and a subclass': [ new Map(), new SubMap() ],
    'Map property': [ Object.assign(new Map(), { a: 1 }), new Map() ],
    'Set size': [ new Set([ 1 ]), new Set() ],
    'Set member': [ new Set([ 1 ]), new Set([ 2 ]) ],
    'Set object member': [ new Set([ { a: 1 }, { b: 1 } ]), new Set([ { a: 1 }, { b: 2 } ]) ],
    'Set equal members': [ new Set([ {}, {}, { a: 1 } ]), new Set([ {}, { a: 1 }, { a: 1 } ]) ],
    'ArrayBuffer bytes': [ bytes(1), bytes(2) ],
    'ArrayBuffer length': [ bytes(0), bytes(0, 0) ],
    'SharedArrayBuffer bytes': [ shared(1), shared(2) ],
    'SharedArrayBuffer and ArrayBuffer': [ shared(1), bytes(1) ],
    'DataView length': [ new DataView(new ArrayBuffer(2)), new DataView(new ArrayBuffer(8)) ],
    'DataView bytes': [ new DataView(bytes(1)), new DataView(bytes(2)) ],
    'typed array element': [ Uint8Array.of(1, 2), Uint8Array.of(1, 3) ],
    'typed array type': [ Uint8Array.of(1), Int8Array.of(1) ],
    'typed array property': [ Object.assign(Uint8Array.of(1), { a: 1 }), Uint8Array.of(1) ],
    'zeros': [ 0, -0 ],
    'array hole': [ new Array(1), [ undefined ] ],
    'array property': [ Object.assign([ 1 ], { a: 1 }), [ 1 ] ],
    'symbol key': [ { [symbol]: 1 }, { [symbol]: 2 } ],
    'prototype': [ Object.create(null), {} ],
    'objects with the same toString()': [ new Point(1), new Point(2) ],
    'Date property': [ Object.assign(new Date(1), { a: 1 }), new Date(1) ],
    'RegExp lastIndex': [ Object.assign(/a/g, { lastIndex: 1 }), /a/g ],
    'Error property': [ Object.assign(new Error('a'), { code: 1 }), Object.assign(new Error('a'), { code: 2 }) ],
    'Error cause': [ new Error('a', { cause: 1 }), new Error('a', { cause: 2 }) ],
    'AggregateError errors': [ new AggregateError([ 1 ]), new AggregateError([ 2 ]) ],
    'boxed symbol': [ Object(symbol), Object(Symbol('key')) ],
    'Promise': [ Promise.resolve(1), Promise.resolve(1) ],
    'WeakMap': [ new WeakMap(), new WeakMap() ],
    'cyclic object': [ cyclic.object(1), cyclic.object(2) ],
    'cyclic array': [ cyclic.array(1), cyclic.array(2) ],
    'cyclic Map': [ cyclic.map(1), cyclic.map(2) ],
    'cyclic Set': [ cyclic.set(1), cyclic.set(2) ],
    'cycle at another place': [ cyclic.object(1), { value: 1, self: cyclic.object(1) } ],

    // Node accepts these.
    'URLSearchParams': [ new URLSearchParams('a=1'), new URLSearchParams('a=2') ]
};

const equal = {
    'Map in another order': [ new Map([ [ 1, 2 ], [ 3, 4 ] ]), new Map([ [ 3, 4 ], [ 1, 2 ] ]) ],
    'Map with object keys': [ new Map([ [ { a: 1 }, 1 ], [ null, 2 ] ]), new Map([ [ null, 2 ], [ { a: 1 }, 1 ] ]) ],
    'Set in another order': [ new Set([ 1, { a: 1 }, { b: 1 } ]), new Set([ { b: 1 }, { a: 1 }, 1 ]) ],
    'ArrayBuffer': [ bytes(1, 2), bytes(1, 2) ],
    'SharedArrayBuffer': [ shared(1), shared(1) ],
    'DataView of the same bytes': [ new DataView(bytes(9, 1), 1), new DataView(bytes(1)) ],
    'NaN': [ [ NaN, new Date(NaN), new Number(NaN) ], [ NaN, new Date(NaN), new Number(NaN) ] ],
    'array with a hole': [ [ 1, , 2 ], [ 1, , 2 ] ],
    'keys in another order': [ { a: 1, [symbol]: 2, b: 3 }, { b: 3, a: 1, [symbol]: 2 } ],
    'objects without a prototype': [ Object.create(null), Object.create(null) ],
    'instances': [ new Point(1), new Point(1) ],
    'Error': [ new RangeError('a', { cause: { b: 1 } }), new RangeError('a', { cause: { b: 1 } }) ],
    'URL': [ new URL('http://a/'), new URL('http://a/') ],
    'cyclic object': [ cyclic.object(1), cyclic.object(1) ],
    'cyclic array': [ cyclic.array(1), cyclic.array(1) ],
    'cyclic Map': [ cyclic.map(1), cyclic.map(1) ],
    'cyclic Set': [ cyclic.set(1), cyclic.set(1) ]
};

// Not with assert.throws(), which is implemented in the same module.
function failure(fn) {
    try {
        fn();
    } catch (e) {
        return e.name;
    }

    return 'passed';
}

for (const [ name, pair ] of Object.entries(different)) {
    for (const [ a, b ] of [ pair, pair.toReversed() ]) {
        assert.is(failure(() => assert.deepEqual(a, b)), 'AssertionError', `${name}: deepEqual()`);
        assert.is(failure(() => assert.notDeepEqual(a, b)), 'passed', `${name}: notDeepEqual()`);
    }
}

for (const [ name, pair ] of Object.entries(equal)) {
    for (const [ a, b ] of [ pair, pair.toReversed() ]) {
        assert.is(failure(() => assert.deepEqual(a, b)), 'passed', `${name}: deepEqual()`);
        assert.is(failure(() => assert.notDeepEqual(a, b)), 'AssertionError', `${name}: notDeepEqual()`);
    }
}
