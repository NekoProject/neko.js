import assert from 'neko:assert';

// The copy of an error has the stack of the original, not that of the call to
// structuredClone().

function fail() {
    throw new TypeError('oops', { cause: new Error('inner') });
}

let error;

try {
    fail();
} catch (e) {
    error = e;
}

const copy = structuredClone(error);

assert.ok(error.stack.includes('fail'), 'the original has a stack');
assert.is(copy.stack, error.stack, 'same stack');
assert.is(copy.cause.stack, error.cause.stack, 'same stack in the cause');
assert.notOk(Object.hasOwn(copy, 'stack'), 'the copy has no stack property of its own');

try {
    throw copy;
} catch (e) {
    assert.is(e.stack, error.stack, 'throwing the copy keeps the stack');
}

const joined = 'a'.repeat(10000) + 'b'.repeat(10000);

for (const stack of [ 'custom', '', '中文', joined ]) {
    const changed = structuredClone(Object.assign(new Error('oops'), { stack }));

    assert.is(changed.stack, stack, `stack set to ${JSON.stringify(stack.slice(0, 10))}`);
    assert.notOk(Object.hasOwn(changed, 'stack'), 'no stack property of its own after it was set');
}

for (const value of [ 42, null, undefined, { a: 1 } ]) {
    const changed = structuredClone(Object.defineProperty(new Error('oops'), 'stack', { value }));

    assert.is(changed.stack, undefined, `stack is ${JSON.stringify(value)}, which is not a string`);
    assert.is(changed.message, 'oops', `message if the stack is ${JSON.stringify(value)}`);
}
