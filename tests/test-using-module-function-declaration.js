import assert from 'neko:assert';

using sync = { port: 1, [Symbol.dispose]() {} };
using first = { port: 2, [Symbol.dispose]() {} }, second = { port: 3, [Symbol.dispose]() {} };
await using late = { port: 4, async [Symbol.asyncDispose]() {} };

function declaration() {
    return [ sync.port, first.port, second.port, late.port ].join();
}

async function asyncDeclaration() {
    return declaration();
}

function* generatorDeclaration() {
    yield sync.port;
    yield late.port;
}

function nested() {
    function inner() {
        return sync.port;
    }

    return inner() + (() => late.port)();
}

function assign() {
    sync = null;
}

const arrow = () => [ sync.port, first.port, second.port, late.port ].join();

assert.eq(declaration(), '1,2,3,4');
assert.eq(arrow(), '1,2,3,4');
assert.eq(await asyncDeclaration(), '1,2,3,4');
assert.eq([ ...generatorDeclaration() ].join(), '1,4');
assert.eq(nested(), 5);
assert.throws(assign, TypeError, 'the variable is constant');
assert.eq(sync.port, 1);
