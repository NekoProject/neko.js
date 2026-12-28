import assert from 'neko:assert';

// An array with a property that can't be copied can't be copied either, and nothing is transferred.

for (const [ name, list ] of [
    [ 'a method', Object.assign([ 1 ], { run() {} }) ],
    [ 'an object with a method', Object.assign([ 1 ], { nested: { run() {} } }) ],
    [ 'a method of an array with holes', Object.assign([ , 1 ], { run() {} }) ],
]) {
    const buffer = new ArrayBuffer(8);

    assert.throws(
        () => structuredClone({ buffer, list }, { transfer: [ buffer ] }),
        e => e instanceof DOMException && e.name === 'DataCloneError',
        `${name}: throws a DataCloneError`
    );
    assert.eq(buffer.detached, false, `${name}: the buffer is not transferred`);

    assert.eq(structuredClone([ ...list ]), [ ...list ], `${name}: a copy of the elements can be made`);
}
