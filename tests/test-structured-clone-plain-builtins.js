import assert from 'neko:assert';

// As in Node.js, these built-in objects are copied like an object of a class of the program,
// although nothing of them is in the copy.

const channel = new BroadcastChannel('plain-builtins');
const objects = [
    channel,
    new TextEncoder(),
    new TextDecoder(),
    new TextEncoderStream(),
    new TextDecoderStream(),
    new EventTarget(),
    new AbortController().signal,
    crypto,
    navigator,
];

for (const object of objects) {
    const copy = structuredClone(object);

    assert.is(Object.getPrototypeOf(copy), Object.prototype, object.constructor.name);
    assert.eq(Object.keys(copy), [], object.constructor.name);
}

channel.close();
