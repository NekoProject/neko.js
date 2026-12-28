import assert from 'neko:assert';

const { port1, port2 } = new MessageChannel();
const buffer = new ArrayBuffer(8);
const values = {
    'function': () => {},
    'function in an array in a Map': new Map([ [ 1, [ () => {} ] ] ]),
    'WeakMap': new WeakMap(),
    'detached buffer': (() => {
        const detached = new ArrayBuffer(8);

        detached.transfer();

        return detached;
    })(),
};

try {
    for (const [ name, value ] of Object.entries(values)) {
        assert.throws(
            () => port1.postMessage(value, [ buffer ]),
            e => e instanceof DOMException && e.name === 'DataCloneError',
            `${name}: throws a DataCloneError`
        );
        assert.eq(buffer.detached, false, `${name}: the buffer is not transferred`);
    }
} finally {
    port1.close();
    port2.close();
}
