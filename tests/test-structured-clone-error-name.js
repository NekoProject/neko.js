import assert from 'neko:assert';

// The name of an error decides the type of its copy. Every other name than those
// of the standard types gives a plain Error, and other properties are not copied.

function check(error, Type, message) {
    const copy = structuredClone(error);

    assert.is(Object.getPrototypeOf(copy), Type.prototype, `${message}: prototype`);
    assert.is(copy.name, Type.name, `${message}: name`);
    assert.is(copy.message, 'oops', `${message}: message`);
    assert.eq(Object.getOwnPropertyNames(copy), [ 'message' ], `${message}: own properties`);
}

class InheritedName extends TypeError {
    constructor(message) {
        super(message);
        this.code = 'ERR_OOPS';
    }
}

class OwnName extends TypeError {
    name = 'OwnName';
}

class NameOfStandardType extends Error {
    get name() {
        return 'RangeError';
    }
}

check(new InheritedName('oops'), TypeError, 'subclass that inherits its name');
check(new OwnName('oops'), Error, 'subclass with its own name');
check(new NameOfStandardType('oops'), RangeError, 'subclass with the name of a standard type');

const named = (error, name) => Object.assign(error, { name });

check(named(new Error('oops'), 'SyntaxError'), SyntaxError, 'name of another type');
check(named(new TypeError('oops'), 'typeerror'), Error, 'unknown name');
check(named(new TypeError('oops'), undefined), Error, 'name undefined');
check(named(new Error('oops'), { toString: () => 'URIError' }), URIError, 'name is converted to a string');

check(new AggregateError([ new Error('inner') ], 'oops'), Error, 'AggregateError');
check(new SuppressedError(new Error('error'), new Error('suppressed'), 'oops'), Error, 'SuppressedError');

const system = Object.assign(new Error('oops'), { code: 'ENOENT', errno: -2, [Symbol('symbol')]: 1, method() {} });

check(system, Error, 'other properties');
assert.eq(Object.getOwnPropertySymbols(structuredClone(system)), [], 'symbols are not copied');
