/* eslint-disable */

// This file has been adapted from the zora.js assertion part.
//

const isObject = value => typeof value === 'object' && value !== null;
const isEnumerable = Object.prototype.propertyIsEnumerable;
const tagOf = Object.prototype.toString;

// Compares like deepStrictEqual() of node:assert. `path` leads from the compared values to `a` and
// `b`: a cycle ends the comparison, and must go back to the same place on both sides.
function deepEqual(a, b, path = { a: [], b: [] }) {
    if (!isObject(a) || !isObject(b)) {
        return Object.is(a, b);
    }

    if (a === b) {
        return true;
    }

    const cycle = path.a.indexOf(a);

    if (cycle !== path.b.indexOf(b)) {
        return false;
    }

    if (cycle !== -1) {
        return true;
    }

    path.a.push(a);
    path.b.push(b);

    const equal = sameType(a, b) && equalContents(a, b, path) && equalProperties(a, b, path);

    path.a.pop();
    path.b.pop();

    return equal;
}

function sameType(a, b) {
    // Like Node, accept another prototype with the same constructor: `Object.create({})` and `{}`.
    const samePrototype = a.constructor === undefined || Object.hasOwn(a, 'constructor')
        ? Object.getPrototypeOf(a) === Object.getPrototypeOf(b)
        : a.constructor === b.constructor;

    return samePrototype && tagOf.call(a) === tagOf.call(b);
}

// Compares what the objects hold besides their properties.
function equalContents(a, b, path) {
    if (a.constructor === Object) {
        return true;
    }

    if (Array.isArray(a)) {
        return a.length === b.length;
    }

    if (a instanceof Map) {
        return equalMaps(a, b, path);
    }

    if (a instanceof Set) {
        return equalSets(a, b, path);
    }

    if (ArrayBuffer.isView(a) || a instanceof ArrayBuffer || a instanceof SharedArrayBuffer) {
        return equalBytes(a, b);
    }

    if (a instanceof RegExp) {
        return a.source === b.source && a.flags === b.flags && a.lastIndex === b.lastIndex;
    }

    if (a instanceof Error) {
        return Object.hasOwn(a, 'cause') === Object.hasOwn(b, 'cause')
            && [ 'name', 'message', 'cause', 'errors' ].every(key => deepEqual(a[key], b[key], path));
    }

    // Nothing tells whether two of these hold the same.
    if ([ Promise, WeakMap, WeakSet, CryptoKey ].some(type => a instanceof type)) {
        return false;
    }

    // Covers Date and boxed primitives. Node ignores these methods in other classes, and so accepts
    // two different URLSearchParams: nothing else shows what is in private fields.
    return [ 'valueOf', 'toString' ].every(name => {
        const method = a[name];

        return typeof method !== 'function'
            || method === Object.prototype[name]
            || deepEqual(a[name](), b[name](), path);
    });
}

function equalMaps(a, b, path) {
    if (a.size !== b.size) {
        return false;
    }

    const unmatched = [];

    for (const [ key, value ] of b) {
        if (isObject(key)) {
            unmatched.push([ key, value ]);
        } else if (!a.has(key) || !deepEqual(a.get(key), value, path)) {
            return false;
        }
    }

    unmatched.reverse();

    for (const [ key, value ] of a) {
        if (isObject(key) && !takeMatch(unmatched, other =>
            deepEqual(key, other[0], path) && deepEqual(value, other[1], path))) {
            return false;
        }
    }

    return unmatched.length === 0;
}

function equalSets(a, b, path) {
    if (a.size !== b.size) {
        return false;
    }

    const unmatched = [];

    for (const item of b) {
        if (!a.has(item)) {
            if (!isObject(item)) {
                return false;
            }

            unmatched.push(item);
        }
    }

    unmatched.reverse();

    for (const item of a) {
        if (!b.has(item) && !takeMatch(unmatched, other => deepEqual(item, other, path))) {
            return false;
        }
    }

    return true;
}

// Searches from the end, where removing is fast. The callers reverse the list, so that is where the
// match is when both sides have the same order.
function takeMatch(list, matches) {
    const index = list.findLastIndex(matches);

    if (index === -1) {
        return false;
    }

    list.splice(index, 1);

    return true;
}

function equalBytes(a, b) {
    if (a.byteLength !== b.byteLength) {
        return false;
    }

    const [ bytesA, bytesB ] = [ a, b ].map(value => ArrayBuffer.isView(value)
        ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        : new Uint8Array(value));
    const length = bytesA.length;

    for (let i = 0; i < length; i++) {
        if (bytesA[i] !== bytesB[i]) {
            return false;
        }
    }

    return true;
}

// Recursion is only in this loop and not in callbacks, so that deep structures fit on the stack.
function equalProperties(a, b, path) {
    const keys = enumerableKeys(a);
    const keysOfB = enumerableKeys(b);

    if (keys.length !== keysOfB.length) {
        return false;
    }

    let i = 0;

    // Reading an element by number is much faster than by the string in `keys`.
    if (hasAllElements(a, keys) && hasAllElements(b, keysOfB)) {
        if (ArrayBuffer.isView(a)) {
            // equalBytes() has compared them.
            i = a.length;
        }

        for (; i < a.length; i++) {
            if (!deepEqual(a[i], b[i], path)) {
                return false;
            }
        }
    }

    for (; i < keys.length; i++) {
        const key = keys[i];

        if (!isEnumerable.call(b, key) || !deepEqual(a[key], b[key], path)) {
            return false;
        }
    }

    return true;
}

function enumerableKeys(object) {
    const keys = Object.keys(object);

    for (const symbol of Object.getOwnPropertySymbols(object)) {
        if (isEnumerable.call(object, symbol)) {
            keys.push(symbol);
        }
    }

    return keys;
}

// Whether `object` is an array without holes or a typed array. The indices come first in its keys.
function hasAllElements(object, keys) {
    return (Array.isArray(object) || ArrayBuffer.isView(object))
        && keys[object.length - 1] === String(object.length - 1);
}

// Whether an exception is the one that throws() expects, by the rules of node:assert. In addition, a
// regular expression can match the message alone.
function matchesException(error, expected) {
    if (expected instanceof RegExp) {
        return expected.test(String(error))
            || typeof error?.message === 'string' && expected.test(error.message);
    }

    if (typeof expected === 'function') {
        // An arrow function has no prototype, and instanceof throws for it.
        if (expected.prototype !== undefined && error instanceof expected) {
            return true;
        }

        return !(expected.prototype instanceof Error) && expected.call({}, error) === true;
    }

    const keys = Object.keys(expected);

    if (expected instanceof Error) {
        keys.push('name', 'message');
    } else if (keys.length === 0) {
        throw new TypeError('The expected exception must not be an empty object');
    }

    return isObject(error) && keys.every(key => {
        if (typeof error[key] === 'string' && expected[key] instanceof RegExp) {
            return expected[key].test(error[key]);
        }

        return key in error && deepEqual(error[key], expected[key]);
    });
}

// A template literal throws for symbols and for objects without a prototype.
function describe(value) {
    try {
        return String(value);
    } catch {
        return Object.prototype.toString.call(value);
    }
}

class AssertionError extends Error {
    constructor(result) {
        super(result.description);
        this.name = 'AssertionError';
        const stack = this.stack
            .split('\n')
            .map(l => l.trim())
            .filter(l => l && !/tjs:assert/.test(l));
        const stackLine = stack[0].replace(/^at/, '').trim();
        this.stack = [
            `at: ${stackLine}`,
            `wanted: ${describe(result.expected)}`,
            `found: ${describe(result.actual)}`,
            `operator: ${result.operator}`
        ].join('\n');
    }
}

const assertMethodHook = (fn) => function (...args) {
    const result = fn(...args);
    if (!result.pass) {
        throw new AssertionError(result);
    }
};
const aliasMethodHook = (methodName) => function (...args) {
    return this[methodName](...args);
};
const AssertPrototype = {
    equal: assertMethodHook((actual, expected, description = 'should be equivalent') => ({
        pass: deepEqual(actual, expected),
        actual,
        expected,
        description,
        operator: "equal" /* EQUAL */
    })),
    equals: aliasMethodHook('equal'),
    eq: aliasMethodHook('equal'),
    deepEqual: aliasMethodHook('equal'),
    notEqual: assertMethodHook((actual, expected, description = 'should not be equivalent') => ({
        pass: !deepEqual(actual, expected),
        actual,
        expected,
        description,
        operator: "notEqual" /* NOT_EQUAL */
    })),
    notEquals: aliasMethodHook('notEqual'),
    notEq: aliasMethodHook('notEqual'),
    notDeepEqual: aliasMethodHook('notEqual'),
    is: assertMethodHook((actual, expected, description = 'should be the same') => ({
        pass: Object.is(actual, expected),
        actual,
        expected,
        description,
        operator: "is" /* IS */
    })),
    same: aliasMethodHook('is'),
    isNot: assertMethodHook((actual, expected, description = 'should not be the same') => ({
        pass: !Object.is(actual, expected),
        actual,
        expected,
        description,
        operator: "isNot" /* IS_NOT */
    })),
    notSame: aliasMethodHook('isNot'),
    ok: assertMethodHook((actual, description = 'should be truthy') => ({
        pass: Boolean(actual),
        actual,
        expected: 'truthy value',
        description,
        operator: "ok" /* OK */
    })),
    truthy: aliasMethodHook('ok'),
    notOk: assertMethodHook((actual, description = 'should be falsy') => ({
        pass: !Boolean(actual),
        actual,
        expected: 'falsy value',
        description,
        operator: "notOk" /* NOT_OK */
    })),
    falsy: aliasMethodHook('notOk'),
    fail: assertMethodHook((description = 'fail called') => ({
        pass: false,
        actual: 'fail called',
        expected: 'fail not called',
        description,
        operator: "fail" /* FAIL */
    })),
    throws: assertMethodHook((func, expected, description) => {
        let caught;
        if (typeof expected === 'string') {
            [expected, description] = [description, expected];
        }
        if (typeof func !== 'function') {
            throw new TypeError('The first argument of throws() must be a function');
        }
        if (expected != null && typeof expected !== 'function' && typeof expected !== 'object') {
            throw new TypeError('The expected exception must be a RegExp, a function or an object');
        }
        try {
            func();
        }
        catch (err) {
            caught = { error: err };
        }
        return {
            pass: caught !== undefined && (expected == null || matchesException(caught.error, expected)),
            actual: caught ? caught.error : 'no thrown error',
            expected: expected ?? 'a thrown error',
            description: description || 'should throw',
            operator: "throws" /* THROWS */
        };
    }),
    doesNotThrow: assertMethodHook((func, expected, description) => {
        let caught;
        if (typeof expected === 'string') {
            [expected, description] = [description, expected];
        }
        try {
            func();
        }
        catch (err) {
            caught = { error: err };
        }
        return {
            pass: caught === undefined,
            expected: 'no thrown error',
            actual: caught && caught.error,
            operator: "doesNotThrow" /* DOES_NOT_THROW */,
            description: description || 'should not throw'
        };
    })
};


export default Object.create(AssertPrototype);
