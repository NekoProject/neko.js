import assert from 'neko:assert';

// structuredClone() keeps the type and the message of the standard errors.

const types = [ Error, EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError ];

function check(copy, original, Type, message) {
    assert.isNot(copy, original, `${message}: is a copy`);
    assert.ok(Error.isError(copy), `${message}: is an Error`);
    assert.is(Object.getPrototypeOf(copy), Type.prototype, `${message}: prototype`);
    assert.is(copy.name, Type.name, `${message}: name`);
    assert.is(copy.message, original.message, `${message}: message`);
}

for (const Type of types) {
    const error = new Type('oops');
    const copy = structuredClone(error);

    check(copy, error, Type, Type.name);
    assert.eq(
        Object.getOwnPropertyDescriptor(copy, 'message'),
        { value: 'oops', writable: true, enumerable: false, configurable: true },
        `${Type.name}: message is a property like the one of the original`
    );
    assert.eq(Object.keys(copy), [], `${Type.name}: no enumerable properties`);

    const empty = new Type();
    const emptyCopy = structuredClone(empty);

    check(emptyCopy, empty, Type, `${Type.name} without a message`);
    assert.notOk(Object.hasOwn(emptyCopy, 'message'), `${Type.name}: no message of its own if there was none`);

    const nested = structuredClone({ error, list: [ error ], map: new Map([ [ 'key', error ] ]) });

    check(nested.error, error, Type, `${Type.name} in an object`);
    check(nested.list[0], error, Type, `${Type.name} in an array`);
    check(nested.map.get('key'), error, Type, `${Type.name} in a Map`);
}

assert.ok(Object.hasOwn(structuredClone(new Error('')), 'message'), 'an empty message is kept');

// Errors that the engine throws are made in another way.
let thrown;

try {
    undefined.property;
} catch (e) {
    thrown = e;
}

check(structuredClone(thrown), thrown, TypeError, 'error thrown by the engine');

const { RangeError: OriginalRangeError } = globalThis;

globalThis.RangeError = class Replaced {};

try {
    const error = new OriginalRangeError('oops');

    check(structuredClone(error), error, OriginalRangeError, 'after replacing the global');
} finally {
    globalThis.RangeError = OriginalRangeError;
}
