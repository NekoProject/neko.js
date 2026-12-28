import assert from 'neko:assert';

// What the code of the program throws is thrown by structuredClone(), and nothing is transferred.

function thrownBy(func) {
    try {
        func();
    } catch (error) {
        return { error };
    }
}

const places = {
    'object': get => Object.defineProperty({}, 'k', { enumerable: true, get }),
    'array': get => Object.defineProperty([ 0 ], 0, { enumerable: true, get }),
    'object in a Map': get => new Map([ [ 1, Object.defineProperty({}, 'k', { enumerable: true, get }) ] ]),
    'name of an Error': get => Object.defineProperty(new Error('oops'), 'name', { get }),
    'stack of an Error': get => Object.defineProperty(new Error('oops'), 'stack', { get }),
    'message that is converted': toString => Object.assign(new Error('oops'), { message: { toString } }),
};
const reasons = [
    new RangeError('stop'),
    new TypeError('stop'),
    new DOMException('stop', 'AbortError'),
    'stop',
    null,
    undefined,
];

for (const [ place, newValue ] of Object.entries(places)) {
    for (const reason of reasons) {
        const buffer = new ArrayBuffer(8);
        const value = newValue(() => {
            throw reason;
        });
        const thrown = thrownBy(() => structuredClone(value, { transfer: [ buffer ] }));

        assert.ok(thrown, `${place}, ${reason}: throws`);
        assert.is(thrown.error, reason, `${place}, ${reason}: throws the same value`);
        assert.eq(buffer.detached, false, `${place}, ${reason}: the buffer is not transferred`);
    }
}
