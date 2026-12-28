import assert from 'neko:assert';

const copyCause = cause => structuredClone(new Error('oops', { cause })).cause;

for (const cause of [ 'why', '', 42, 1n, true, null, { a: [ 1, { b: 2 } ] }, new Map([ [ 'key', [ 1 ] ] ]) ]) {
    assert.eq(copyCause(cause), cause, `cause ${JSON.stringify(cause, (_, v) => typeof v === 'bigint' ? `${v}n` : v)}`);
}

const object = {};

assert.isNot(copyCause(object), object, 'the cause is a copy');
assert.eq(
    Object.getOwnPropertyDescriptor(structuredClone(new Error('oops', { cause: 1 })), 'cause'),
    { value: 1, writable: true, enumerable: false, configurable: true },
    'cause is a property like the one of the original'
);
assert.is(structuredClone(Object.assign(new Error('oops'), { cause: 'assigned' })).cause, 'assigned', 'assigned cause');

const withUndefined = structuredClone(new Error('oops', { cause: undefined }));

assert.ok(Object.hasOwn(withUndefined, 'cause'), 'a cause that is undefined is kept');
assert.is(withUndefined.cause, undefined, 'the cause is still undefined');
assert.notOk(Object.hasOwn(structuredClone(new Error('oops')), 'cause'), 'no cause if there was none');

const inner = new RangeError('inner', { cause: { code: 1 } });
const middle = new TypeError('middle', { cause: inner });
const outer = structuredClone(new Error('outer', { cause: middle }));

assert.is(outer.message, 'outer', 'message of the outer error');
assert.ok(outer.cause instanceof TypeError, 'type of the cause');
assert.is(outer.cause.message, 'middle', 'message of the cause');
assert.ok(outer.cause.cause instanceof RangeError, 'type of the cause of the cause');
assert.is(outer.cause.cause.message, 'inner', 'message of the cause of the cause');
assert.eq(outer.cause.cause.cause, { code: 1 }, 'an object at the end');

class CauseOnPrototype extends Error {}

CauseOnPrototype.prototype.cause = 'on the prototype';

const getter = Object.defineProperty(new Error('oops'), 'cause', { get: () => 'getter', enumerable: true });

assert.notOk('cause' in structuredClone(getter), 'a getter is not copied');
assert.notOk('cause' in structuredClone(new CauseOnPrototype('oops')), 'a cause on the prototype is not copied');
