import assert from 'neko:assert';

// Copying an error can run code of the program, which can change that error. The
// name is read first, then the message and the cause, and the stack last.

let ran = [];

// Runs `change`, and makes it likely that memory which it released is used again.
function run(name, change) {
    ran.push(name);
    change?.();

    for (let i = 0; i < 300; i++) {
        ({ i, text: `text ${i}` });
    }

    neko.engine.gc.run();
}

function getter(object, name, value, change) {
    return Object.defineProperty(object, name, {
        configurable: true,
        enumerable: true,
        get() {
            run(name, change);

            return value;
        },
    });
}

function converted(name, value, change) {
    return {
        toString() {
            run(name, change);

            return value;
        },
    };
}

function copy(error, expected) {
    ran = [];

    const [ result ] = structuredClone([ error ]);

    assert.eq(ran, expected, `code that ran: ${expected}`);

    return result;
}

function remove(error) {
    delete error.message;
    delete error.cause;
}

{
    const error = new Error('oops', { cause: { old: 1 } });

    getter(error, 'name', 'TypeError', () => remove(error));

    const result = copy(error, [ 'name' ]);

    assert.ok(result instanceof TypeError, 'type from the getter of the name');
    assert.notOk(Object.hasOwn(result, 'message'), 'message deleted by the name');
    assert.notOk(Object.hasOwn(result, 'cause'), 'cause deleted by the name');
}

{
    const error = new Error('old', { cause: { old: 1 } });

    getter(error, 'name', 'Error', () => {
        error.message = 'new';
        error.cause = { new: 1 };
    });

    const result = copy(error, [ 'name' ]);

    assert.is(result.message, 'new', 'message replaced by the name');
    assert.eq(result.cause, { new: 1 }, 'cause replaced by the name');
}

{
    const error = new Error('replaced', { cause: { old: 1 } });

    error.message = converted('message', 'converted', () => remove(error));

    const result = copy(error, [ 'message' ]);

    assert.is(result.message, 'converted', 'message that deletes itself');
    assert.eq(result.cause, { old: 1 }, 'cause deleted by the message');
}

for (const change of [ remove, error => Object.assign(error, { message: 'new', cause: { new: 1 } }) ]) {
    const error = new Error('oops', { cause: { old: 1 } });

    getter(error, 'stack', 'custom', () => change(error));

    const result = copy(error, [ 'stack' ]);

    assert.is(result.stack, 'custom', 'stack from its getter');
    assert.is(result.message, 'oops', 'message changed by the stack');
    assert.eq(result.cause, { old: 1 }, 'cause changed by the stack');
}

{
    const cause = [ 0, { last: 1 } ];
    const error = new Error('oops', { cause });

    getter(cause, 0, 'first', () => remove(error));

    const result = copy(error, [ 0 ]);

    assert.is(result.message, 'oops', 'message deleted by the cause');
    assert.eq(result.cause, [ 'first', { last: 1 } ], 'cause that deletes itself');
}

{
    const list = [ new Error('oops', { cause: { old: 1 } }) ];

    getter(list[0], 'name', 'RangeError', () => {
        list.length = 0;
    });
    ran = [];

    const [ result ] = structuredClone(list);

    assert.eq(ran, [ 'name' ], 'the getter ran');
    assert.eq(list, [], 'the array has let go of the error');
    assert.ok(result instanceof RangeError, 'type of the error that was removed');
    assert.is(result.message, 'oops', 'message of the error that was removed');
    assert.eq(result.cause, { old: 1 }, 'cause of the error that was removed');
}

{
    const error = new Error('replaced');

    getter(error, 'name', 'URIError');
    error.message = converted('message', 'oops');
    error.cause = getter([ 0 ], 0, 'cause');
    getter(error, 'stack', 'custom');
    copy(error, [ 'name', 'message', 'stack', 0 ]);
}

// The getter changes the object or the Map that has the error.
{
    const parent = { error: new Error('oops'), last: 1 };

    getter(parent.error, 'name', 'TypeError', () => {
        delete parent.error;

        for (let i = 0; i < 200; i++) {
            parent[`k${i}`] = { i };
        }
    });

    const result = structuredClone(parent);

    assert.eq(Object.keys(result), [ 'error', 'last' ], 'properties from before the change');
    assert.ok(result.error instanceof TypeError, 'error that was removed from its object');
    assert.is(result.last, 1, 'property after the error');
}

{
    const parent = new Map([ [ 'error', new Error('oops') ], [ 'last', 1 ] ]);

    getter(parent.get('error'), 'name', 'TypeError', () => {
        parent.clear();

        for (let i = 0; i < 200; i++) {
            parent.set(`k${i}`, { i });
        }
    });

    const result = structuredClone(parent);

    assert.eq([ ...result.keys() ], [ 'error', 'last' ], 'records from before the change');
    assert.ok(result.get('error') instanceof TypeError, 'error that was removed from its Map');
    assert.is(result.get('last'), 1, 'record after the error');
}

// Everything that throws makes the copy fail.
const fail = () => {
    throw new RangeError('failed');
};

for (const [ name, error ] of [
    [ 'name', getter(new Error('oops'), 'name', '', fail) ],
    [ 'name', Object.assign(new Error('oops'), { name: converted('name', '', fail) }) ],
    [ 'message', Object.assign(new Error('oops'), { message: converted('message', '', fail) }) ],
    [ 'stack', getter(new Error('oops'), 'stack', '', fail) ],
    [ 0, new Error('oops', { cause: getter([ 0 ], 0, '', fail) }) ],
]) {
    ran = [];
    assert.throws(() => structuredClone(error), /failed/, `${name} throws`);
    assert.eq(ran, [ name ], `${name} ran`);
}

for (const name of [ 'name', 'message' ]) {
    const error = Object.assign(new Error('oops'), { [name]: Symbol('symbol') });

    assert.throws(() => structuredClone(error), Error, `a Symbol as the ${name} cannot be converted`);
}
