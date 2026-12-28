import assert from 'neko:assert';

const params = new URLSearchParams('a=1&b=2');

for (const [ method, expected ] of [
    [ 'entries', [ [ 'a', '1' ], [ 'b', '2' ] ] ],
    [ 'keys', [ 'a', 'b' ] ],
    [ 'values', [ '1', '2' ] ],
]) {
    const iterator = params[method]();

    assert.deepEqual(iterator.next(), { value: expected[0], done: false }, `${method}() first`);
    assert.deepEqual(iterator.next(), { value: expected[1], done: false }, `${method}() second`);
    assert.deepEqual(iterator.next(), { value: undefined, done: true }, `${method}() end`);
    assert.deepEqual(iterator.next(), { value: undefined, done: true }, `${method}() after the end`);

    assert.deepEqual([ ...params[method]() ], expected, `${method}() spread`);
    assert.deepEqual(params[method]().take(1).toArray(), [ expected[0] ], `${method}() has the iterator helpers`);
}

const iterator = params.keys();
const other = params.keys();

iterator.next();
assert.eq(iterator.next().value, 'b');
assert.eq(other.next().value, 'a', 'each iterator has its own position');
assert.eq(iterator[Symbol.iterator](), iterator);
assert.ok(iterator instanceof Iterator);
assert.eq(String(iterator), '[object URLSearchParams Iterator]');

assert.eq(URLSearchParams.prototype[Symbol.iterator], URLSearchParams.prototype.entries);
assert.deepEqual([ ...params ], [ [ 'a', '1' ], [ 'b', '2' ] ]);

for (const value of [ undefined, {}, params, new Map().keys(), Object.getPrototypeOf(iterator) ]) {
    assert.throws(() => iterator.next.call(value), TypeError);
}

assert.throws(() => params.keys.call({}), TypeError);
