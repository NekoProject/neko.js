import assert from 'neko:assert';

// Getters of array elements that return a new object each time. Nothing else refers to it,
// so the next one could get the same address.

const list = [];

for (let i = 0; i < 50; i++) {
    Object.defineProperty(list, i, { enumerable: true, get: () => ({ i }) });
}

assert.eq(structuredClone(list).map(({ i }) => i), list.map(({ i }) => i));

const { port1, port2 } = new MessageChannel();
const received = new Promise(resolve => {
    port2.onmessage = event => resolve(event.data);
});

port1.postMessage(list);
assert.eq((await received).map(({ i }) => i), list.map(({ i }) => i));
port1.close();
port2.close();
