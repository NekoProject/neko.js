import assert from 'neko:assert';

// The copy of a DOMException has the stack of the original, not that of the call to
// structuredClone().

function fail() {
    throw new DOMException('oops', 'AbortError');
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
assert.eq(
    Object.getOwnPropertyDescriptor(copy, 'stack'),
    Object.getOwnPropertyDescriptor(error, 'stack'),
    'stack is a property like the one of the original'
);

try {
    throw copy;
} catch (e) {
    assert.is(e.stack, error.stack, 'throwing the copy keeps the stack');
}

const withStack = descriptor =>
    Object.defineProperty(new DOMException('oops', 'AbortError'), 'stack', { configurable: true, ...descriptor });

for (const stack of [ 'custom', '', '中文', 'a'.repeat(10000) + 'b'.repeat(10000) ]) {
    assert.is(
        structuredClone(withStack({ value: stack })).stack,
        stack,
        `stack set to ${JSON.stringify(stack.slice(0, 10))}`
    );
}

assert.is(structuredClone(withStack({ get: () => 'getter' })).stack, 'getter', 'stack from a getter');

// Like that of any other error, a stack that is not a string is left out.
for (const [ name, value ] of Object.entries({ number: 42, null: null, undefined, object: { a: 1 }, function() {} })) {
    const changed = structuredClone(withStack({ value }));

    assert.is(changed.stack, undefined, `${name} as the stack`);
    assert.is(changed.name, 'AbortError', `${name} as the stack: name`);
    assert.is(changed.message, 'oops', `${name} as the stack: message`);
}

const deleted = new DOMException('oops', 'AbortError');

delete deleted.stack;
assert.is(structuredClone(deleted).stack, undefined, 'a stack that was deleted');

const thrown = new RangeError('failed');

assert.throws(
    () => structuredClone(withStack({
        get() {
            throw thrown;
        },
    })),
    e => e === thrown,
    'what the getter throws is thrown unchanged'
);
