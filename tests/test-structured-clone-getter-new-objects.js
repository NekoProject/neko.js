import assert from 'neko:assert';

// A getter returns a new object each time. Nothing else refers to it once it is written, so the next one
// could get its address and be taken for the same object.

const COUNT = 50;
const get = i => ({ enumerable: true, get: () => ({ n: i }) });
const list = [];
const object = {};

for (let i = 0; i < COUNT; i++) {
    Object.defineProperty(list, i, get(i));
    Object.defineProperty(object, `k${i}`, get(i));
}

const expected = Array.from({ length: COUNT }, (_, i) => i);

assert.eq(structuredClone(list).map(({ n }) => n), expected, 'elements of an array');
assert.eq(Object.values(structuredClone(object)).map(({ n }) => n), expected, 'properties of an object');

const { port1, port2 } = new MessageChannel();
const received = new Promise(resolve => {
    port2.onmessage = event => resolve(event.data);
});

port1.postMessage(list);
assert.eq((await received).map(({ n }) => n), expected, 'elements of an array in a message');
port1.close();
port2.close();
