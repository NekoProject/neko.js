import assert from 'neko:assert';

// Objects that appear more than once, inside or outside of an error, do so in
// the copy, too.

const shared = { name: 'shared' };
const error = new TypeError('oops', { cause: { shared } });
const after = { name: 'after' };

// `after` is first seen after the error: a reference to it is wrong if the reader
// and the writer count the objects of an error differently.
const copy = structuredClone([
    error,
    error,
    after,
    shared,
    new Map([ [ error, after ], [ after, error ] ]),
    new Set([ error, after ]),
    after,
]);
const [ first, second, afterCopy, sharedCopy, map, set, last ] = copy;

assert.ok(first instanceof TypeError, 'the error is copied');
assert.is(second, first, 'the same error in the array');
assert.eq(afterCopy, after, 'the object after the error is copied');
assert.is(last, afterCopy, 'the same object after the error');
assert.eq(sharedCopy, shared, 'the object that the cause contains is copied');
assert.is(first.cause.shared, sharedCopy, 'the same object in the cause and outside of it');
assert.is(map.get(first), afterCopy, 'the error as a key of a Map');
assert.is(map.get(afterCopy), first, 'the error as a value of a Map');
assert.eq(set.size, 2, 'size of the Set');
assert.ok(set.has(first), 'the error in a Set');
assert.ok(set.has(afterCopy), 'the object after the error in a Set');

const self = new RangeError('self');

self.cause = self;

const selfCopy = structuredClone(self);

assert.ok(selfCopy instanceof RangeError, 'an error that is its own cause is copied');
assert.isNot(selfCopy, self, 'an error that is its own cause is a copy');
assert.is(selfCopy.cause, selfCopy, 'the copy is its own cause');

const container = { list: [] };

container.error = new Error('contained', { cause: container });
container.list.push(container.error);

const containerCopy = structuredClone(container);

assert.isNot(containerCopy, container, 'the object that contains the error is a copy');
assert.is(containerCopy.error.message, 'contained', 'message of the contained error');
assert.is(containerCopy.error.cause, containerCopy, 'the cause is the copy that contains the error');
assert.is(containerCopy.list[0], containerCopy.error, 'the same error in the list');

const a = new Error('a');
const b = new Error('b', { cause: a });

a.cause = b;

const aCopy = structuredClone(a);

assert.is(aCopy.cause.message, 'b', 'two errors that are the cause of each other');
assert.is(aCopy.cause.cause, aCopy, 'back to the first one');
