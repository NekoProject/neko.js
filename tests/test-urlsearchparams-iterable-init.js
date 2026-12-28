import assert from 'neko:assert';

// Whatever is iterable is a list of pairs, and so is each pair. Other objects are records.

const form = new FormData();

form.append('a', '1');
form.append('a', '2');

function *pairs() {
    yield [ 'a', 1 ];
    yield new Set([ 'b', 2 ]);
}

function *samePairAgain() {
    const pair = [ 'a', 1 ];

    yield pair;
    pair[0] = 'b';
    yield pair;
}

// Each item is converted before the next one is read.
const changing = [ { toString() {
    changing[1] = 'new';

    return 'a';
} }, 'old' ];

const ownIterator = Object.assign([ [ 'a', 1 ] ], { *[Symbol.iterator]() {
    yield [ 'b', 2 ];
} });

for (const [ message, init, expected ] of [
    [ 'array', [ [ 'a', '1' ], [ 'a', '2' ] ], 'a=1&a=2' ],
    [ 'empty array', [], '' ],
    [ 'Map', new Map([ [ 'page', '2' ], [ 'q', 'x y' ] ]), 'page=2&q=x+y' ],
    [ 'empty Map', new Map(), '' ],
    [ 'iterator of a Map', new Map([ [ 'a', '1' ] ]).entries(), 'a=1' ],
    [ 'Headers', new Headers({ a: '1' }), 'a=1' ],
    [ 'FormData', form, 'a=1&a=2' ],
    [ 'generator', pairs(), 'a=1&b=2' ],
    [ 'generator that reuses its pair', samePairAgain(), 'a=1&b=1' ],
    [ 'array with an iterator of its own', ownIterator, 'b=2' ],
    [ 'pair that changes while it is read', [ changing ], 'a=new' ],
    [ 'pair that holds undefined', [ [ 'a', undefined ] ], 'a=undefined' ],
    [ 'URLSearchParams', new URLSearchParams('a=1&a=2'), 'a=1&a=2' ],
    [ 'record', { a: 1, b: null }, 'a=1&b=null' ],
    [ 'record without a prototype', Object.assign(Object.create(null), { a: 1 }), 'a=1' ],
    [ 'record whose iterator is null', Object.defineProperty({ a: 1 }, Symbol.iterator, { value: null }), 'a=1' ],
    [ 'function', Object.assign(() => {}, { a: 1 }), 'a=1' ],
]) {
    assert.eq(String(new URLSearchParams(init)), expected, message);
}
