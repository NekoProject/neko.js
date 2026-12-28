import assert from 'neko:assert';

// The message of a copied error is always a string, and only taken from a
// property that the error itself has and that is not a getter.

const withMessage = message => Object.assign(new Error('replaced'), { message });

for (const [ message, expected ] of [
    [ 42, '42' ],
    [ null, 'null' ],
    [ undefined, 'undefined' ],
    [ { toString: () => 'converted' }, 'converted' ],
    [ [ 1, 2 ], '1,2' ],
]) {
    assert.is(structuredClone(withMessage(message)).message, expected, `converted to ${expected}`);
}

function checkNone(error, message) {
    const copy = structuredClone(error);

    assert.notOk(Object.hasOwn(copy, 'message'), `${message}: no message of its own`);
    assert.is(copy.message, '', `${message}: empty message`);
}

class MessageOnPrototype extends Error {}

MessageOnPrototype.prototype.message = 'on the prototype';

checkNone(Object.defineProperty(new Error('oops'), 'message', { get: () => 'getter' }), 'getter');
checkNone(new MessageOnPrototype(), 'message on the prototype');

for (const message of [ '', 'é', '中文 😀', 'lone surrogate \uD800', 'zero \0 byte' ]) {
    assert.is(structuredClone(new Error(message)).message, message, `message ${JSON.stringify(message)}`);
}

// QuickJS keeps the result of joining long strings in pieces.
for (const [ a, b ] of [ [ 'a', 'b' ], [ '中', 'b' ] ]) {
    const joined = a.repeat(10000) + b.repeat(10000);

    assert.is(structuredClone(withMessage(joined)).message, joined, `message joined from ${a} and ${b}`);
}
