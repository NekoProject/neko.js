import assert from 'neko:assert';

// A hole is not filled with what Array.prototype has at that index.

let copy;

Array.prototype[1] = 'inherited';

try {
    copy = structuredClone([ 1, , 3 ]);
} finally {
    delete Array.prototype[1];
}

assert.eq(copy, [ 1, , 3 ], 'the value of the prototype is not copied');

const calls = [];

Object.defineProperty(Array.prototype, 0, {
    configurable: true,
    get() {
        calls.push('get');
    },
    set() {
        calls.push('set');
    }
});

let element;

try {
    copy = structuredClone([ , 2 ]);
    // The copy defines its elements, so the setter does not get this one.
    element = structuredClone(Object.defineProperty([], 0, { value: 'own', enumerable: true }));
} finally {
    delete Array.prototype[0];
}

assert.eq(calls, [], 'no getter or setter of the prototype is called');
assert.eq(copy, [ , 2 ], 'the hole is kept');
assert.eq(element, [ 'own' ], 'an own element is copied');
