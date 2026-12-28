// The buffer of a Memory cannot be transferred: whoever got it would keep the
// address after the memory has grown and moved. Copying works (NJS-86).

import assert from 'neko:assert';

// (module (memory (export "m") 1))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    5, 3, 1, 0, 1,
    7, 5, 1, 1, 109, 2, 0,
]));
const memories = {
    standalone: new WebAssembly.Memory({ initial: 1 }),
    exported: new WebAssembly.Instance(module).exports.m,
    'without pages': new WebAssembly.Memory({ initial: 0 }),
};
const { port1, port2 } = new MessageChannel();

const isDataCloneError = fn => {
    try {
        fn();
    } catch (e) {
        return e instanceof DOMException && e.name === 'DataCloneError';
    }

    return false;
};

for (const [ name, m ] of Object.entries(memories)) {
    const { buffer } = m;
    const { byteLength } = buffer;

    for (const method of [ 'transfer', 'transferToFixedLength', 'transferToImmutable' ]) {
        // Not every engine has transferToImmutable().
        if (!(method in ArrayBuffer.prototype)) {
            continue;
        }

        assert.throws(() => buffer[method](), TypeError, `${name}: ${method}()`);
        assert.throws(() => buffer[method](0), TypeError, `${name}: ${method}(0)`);
        assert.throws(() => buffer[method](1), TypeError, `${name}: ${method}(1)`);
    }

    assert.ok(isDataCloneError(() => structuredClone(buffer, { transfer: [ buffer ] })), `${name}: structuredClone()`);
    assert.ok(isDataCloneError(() => port1.postMessage(buffer, [ buffer ])), `${name}: postMessage()`);

    // All or nothing: what else is in the list isn't transferred either.
    const other = new ArrayBuffer(8);

    assert.ok(isDataCloneError(() => structuredClone(null, { transfer: [ other, buffer ] })));
    assert.ok(isDataCloneError(() => port1.postMessage(null, [ other, buffer ])));
    assert.eq(other.byteLength, 8, `${name}: the other buffer is not detached`);

    assert.is(m.buffer, buffer, `${name}: the Memory has the same buffer`);
    assert.eq(buffer.byteLength, byteLength, `${name}: which is not detached`);
}

// Copies are ordinary buffers.
{
    const { buffer } = memories.standalone;

    new Uint8Array(buffer)[1] = 5;

    const received = new Promise(resolve => {
        port2.onmessage = e => resolve(e.data);
    });

    port1.postMessage(buffer);

    for (const copy of [ structuredClone(buffer), buffer.slice(), await received ]) {
        assert.eq(copy.byteLength, 65536);
        assert.eq(new Uint8Array(copy.transfer())[1], 5);
        assert.eq(copy.byteLength, 0, 'a copy can be transferred');
    }

    assert.eq(buffer.byteLength, 65536);
}

port1.close();
port2.close();
