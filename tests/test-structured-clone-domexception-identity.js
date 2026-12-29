import assert from 'neko:assert';

// A DOMException anywhere in a value: next to objects that appear more than once, as
// the cause of an error, and with a getter that changes what contains it.

const error = new DOMException('oops', 'AbortError');
const after = { name: 'after' };

// `after` is first seen after the error: a reference to it is wrong if the reader
// and the writer count the objects differently.
const [ first, second, afterCopy, map, last ] = structuredClone([
    error,
    error,
    after,
    new Map([ [ error, after ], [ after, error ] ]),
    after,
]);

assert.ok(first instanceof DOMException, 'the error is copied');
assert.is(second, first, 'the same error in the array');
assert.eq(afterCopy, after, 'the object after the error is copied');
assert.is(last, afterCopy, 'the same object after the error');
assert.is(map.get(first), afterCopy, 'the error as a key of a Map');
assert.is(map.get(afterCopy), first, 'the error as a value of a Map');

const { reason } = AbortSignal.abort();
const outer = structuredClone(new TypeError('outer', { cause: reason }));

assert.ok(outer instanceof TypeError, 'an error with a DOMException as its cause');
assert.ok(outer.cause instanceof DOMException, 'the cause is a DOMException');
assert.is(outer.cause.name, 'AbortError', 'name of the cause');
assert.is(outer.cause.message, reason.message, 'message of the cause');
assert.is(outer.cause.code, 20, 'code of the cause');

const aggregate = structuredClone({ errors: [ reason, new Error('other', { cause: reason }) ] });

assert.is(aggregate.errors[1].cause, aggregate.errors[0], 'the same DOMException in a list and as a cause');

for (const [ name, parent, remove, read ] of [
    [ 'array', [ null, { last: 1 } ], v => (v.length = 0), v => v ],
    [ 'object', { 0: null, 1: { last: 1 } }, v => [ 0, 1 ].forEach(key => delete v[key]), v => [ v[0], v[1] ] ],
    [ 'Map', new Map([ [ 0, null ], [ 1, { last: 1 } ] ]), v => v.clear(), v => [ v.get(0), v.get(1) ] ],
]) {
    const removed = Object.defineProperty(new DOMException('removed', 'NotFoundError'), 'stack', {
        get() {
            remove(parent);

            // Makes it likely that memory which was released is used again.
            for (let i = 0; i < 300; i++) {
                ({ i, text: `text ${i}` });
            }

            neko.engine.gc.run();

            return 'getter';
        },
    });

    if (parent instanceof Map) {
        parent.set(0, removed);
    } else {
        parent[0] = removed;
    }

    const [ copy ] = read(structuredClone(parent));

    assert.is(copy.name, 'NotFoundError', `${name}: name of the error that was removed`);
    assert.is(copy.message, 'removed', `${name}: message of the error that was removed`);
    assert.is(copy.stack, 'getter', `${name}: stack of the error that was removed`);
}
