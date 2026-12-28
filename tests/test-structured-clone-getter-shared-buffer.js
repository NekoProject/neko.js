import assert from 'neko:assert';

// The memory of a SharedArrayBuffer that a getter created is still needed when the data is read.

const COUNT = 20;
const SIZE = 16384;

function newShared(byte) {
    const shared = new SharedArrayBuffer(SIZE);

    new Uint8Array(shared).fill(byte);

    return shared;
}

function check(copy, description) {
    for (let i = 0; i < COUNT; i++) {
        const bytes = new Uint8Array(copy[i]);

        assert.eq(bytes.length, SIZE, `${description}: size of buffer ${i}`);
        assert.ok(bytes.every(byte => byte === i + 1), `${description}: contents of buffer ${i}`);
    }
}

const list = [];

for (let i = 0; i < COUNT; i++) {
    Object.defineProperty(list, i, { enumerable: true, get: () => newShared(i + 1) });
}

check(structuredClone(list), 'structuredClone()');

const { port1, port2 } = new MessageChannel();
const received = new Promise(resolve => {
    port2.onmessage = e => resolve(e.data);
});

port1.postMessage(list);

// They take the memory if the message does not keep it.
const others = Array.from({ length: COUNT * 5 }, () => newShared(255));

check(await received, 'postMessage()');
assert.eq(new Uint8Array(others[0])[0], 255, 'other buffers are not changed');
port1.close();
port2.close();

const kept = newShared(1);
const [ first, second ] = structuredClone([ kept, new Uint8Array(kept) ]);

new Uint8Array(kept)[0] = 42;
assert.is(second.buffer, first, 'the array uses the copied buffer');
assert.eq(second[0], 42, 'the memory is shared with the original');
