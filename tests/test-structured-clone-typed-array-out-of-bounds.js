import assert from 'neko:assert';

// A typed array whose buffer has become too small for it, or is detached,
// cannot be copied. The copy used to be an empty array in some of these cases.

const newBuffer = () => new ArrayBuffer(16, { maxByteLength: 32 });

function refused(value, message, transfer = []) {
    const extra = new ArrayBuffer(8);

    assert.throws(
        () => structuredClone(value, { transfer: [ extra, ...transfer ] }),
        e => e instanceof DOMException && e.name === 'DataCloneError',
        `${message}: throws`
    );
    assert.eq(extra.detached, false, `${message}: no buffer is transferred`);
}

const arrays = {
    'at the start, length given': buffer => new Uint8Array(buffer, 0, 16),
    'length given': buffer => new Uint8Array(buffer, 8, 4),
    'no length given': buffer => new Uint8Array(buffer, 8),
};

for (const [ name, newArray ] of Object.entries(arrays)) {
    const small = newBuffer();
    const outside = newArray(small);

    small.resize(4);
    refused(outside, `${name}, buffer too small`, [ small ]);
    assert.eq(small.detached, false, `${name}: the buffer that is too small is not transferred`);

    const gone = newBuffer();
    const detached = newArray(gone);

    gone.transfer();
    refused(detached, `${name}, buffer detached`);

    // The getter runs after the buffer has been written, so that only a
    // reference to it is left to write for the array.
    for (const [ change, done ] of [
        [ buffer => buffer.transfer(), buffer => buffer.detached ],
        [ buffer => buffer.resize(4), buffer => buffer.byteLength === 4 ],
    ]) {
        const buffer = newBuffer();
        const value = [ buffer, null, newArray(buffer) ];

        Object.defineProperty(value, 1, { enumerable: true, get: () => void change(buffer) });
        refused(value, `${name}, changed while copying by ${change}`);
        assert.ok(done(buffer), `${name}: the getter ran: ${change}`);
    }
}

const back = newBuffer();
const restored = new Uint8Array(back, 8, 4);

back.resize(4);
back.resize(16);
assert.eq(structuredClone(restored).byteOffset, 8, 'byteOffset once the buffer is large enough again');
assert.eq(structuredClone(restored).length, 4, 'length once the buffer is large enough again');
