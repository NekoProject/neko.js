import assert from 'neko:assert';

// A DataView whose buffer has become too small for it, or is detached, cannot
// be copied.

const newBuffer = () => new ArrayBuffer(16, { maxByteLength: 32 });

const back = newBuffer();
const restored = new DataView(back, 8, 4);

back.resize(4);
back.resize(16);
assert.eq(structuredClone(restored).byteOffset, 8, 'byteOffset once the buffer is large enough again');
assert.eq(structuredClone(restored).byteLength, 4, 'byteLength once the buffer is large enough again');

function refused(value, message, transfer = []) {
    const extra = new ArrayBuffer(8);

    assert.throws(
        () => structuredClone(value, { transfer: [ extra, ...transfer ] }),
        e => e instanceof DOMException && e.name === 'DataCloneError',
        `${message}: throws`
    );
    assert.eq(extra.detached, false, `${message}: no buffer is transferred`);
}

const views = {
    'length given': buffer => new DataView(buffer, 8, 4),
    'no length given': buffer => new DataView(buffer, 8),
};

for (const [ name, newView ] of Object.entries(views)) {
    const small = newBuffer();
    const outside = newView(small);

    small.resize(4);
    refused(outside, `${name}, buffer too small`, [ small ]);
    assert.eq(small.detached, false, `${name}: the buffer that is too small is not transferred`);

    const gone = newBuffer();
    const detached = newView(gone);

    gone.transfer();
    refused(detached, `${name}, buffer detached`);

    // The getter runs after the buffer has been written, so that only a
    // reference to it is left to write for the view.
    for (const [ change, done ] of [
        [ buffer => buffer.transfer(), buffer => buffer.detached ],
        [ buffer => buffer.resize(4), buffer => buffer.byteLength === 4 ],
    ]) {
        const buffer = newBuffer();
        const value = [ buffer, null, newView(buffer) ];

        Object.defineProperty(value, 1, { enumerable: true, get: () => void change(buffer) });
        refused(value, `${name}, changed while copying by ${change}`);
        assert.ok(done(buffer), `${name}: the getter ran: ${change}`);
    }
}
