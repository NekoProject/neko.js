import assert from 'neko:assert';

// structuredClone() keeps the name, the message and the code of a DOMException.

function check(copy, original, message) {
    assert.isNot(copy, original, `${message}: is a copy`);
    assert.is(Object.getPrototypeOf(copy), DOMException.prototype, `${message}: prototype`);
    assert.is(copy.name, original.name, `${message}: name`);
    assert.is(copy.message, original.message, `${message}: message`);
    assert.is(copy.code, original.code, `${message}: code`);
}

const error = new DOMException('oops', 'AbortError');
const copy = structuredClone(error);

check(copy, error, 'AbortError');
assert.is(copy.code, 20, 'code of an AbortError');
assert.is(String(copy), 'AbortError: oops', 'as a string');
assert.eq(Object.keys(copy), [], 'no enumerable properties');

for (const args of [
    [],
    [ 'only a message' ],
    [ '', 'DataCloneError' ],
    [ 'a name without a code', 'OwnError' ],
    [ 'a\0b 中文 😀 \ud800', '名\0é' ],
    [ 'left'.repeat(3000) + 'right'.repeat(3000), 'NotFoundError' ],
]) {
    const original = new DOMException(...args);

    check(structuredClone(original), original, JSON.stringify(args).slice(0, 40));
}

const nested = structuredClone({ error, list: [ error ], map: new Map([ [ 'key', error ] ]) });

check(nested.error, error, 'in an object');
check(nested.list[0], error, 'in an array');
check(nested.map.get('key'), error, 'in a Map');

// Those that the runtime itself makes.
const { reason } = AbortSignal.abort();

check(structuredClone(reason), reason, 'reason of an aborted signal');

let thrown;

try {
    atob('*');
} catch (e) {
    thrown = e;
}

assert.is(thrown.name, 'InvalidCharacterError', 'atob() throws a DOMException');
check(structuredClone(thrown), thrown, 'thrown by the engine');

// As in Node.js, the rest is left out: other properties, and what a subclass adds.
const changed = Object.assign(new DOMException('oops', 'AbortError'), { cause: { a: 1 }, extra() {} });

Object.defineProperty(changed, 'name', { value: 'Other' });
Object.defineProperty(changed, 'message', { value: 'other' });

const changedCopy = structuredClone(changed);

check(changedCopy, error, 'with other properties');
assert.notOk('cause' in changedCopy, 'an assigned cause is not copied');
assert.notOk('extra' in changedCopy, 'an assigned property is not copied');

check(
    structuredClone(new WebSocketError('oops', { closeCode: 4000, reason: 'bye' })),
    new DOMException('oops', 'WebSocketError'),
    'a subclass'
);

const { DOMException: OriginalDOMException } = globalThis;

globalThis.DOMException = class Replaced {};

try {
    assert.is(
        Object.getPrototypeOf(structuredClone(error)),
        OriginalDOMException.prototype,
        'after replacing the global'
    );
} finally {
    globalThis.DOMException = OriginalDOMException;
}
