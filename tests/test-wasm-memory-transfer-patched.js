// JS checks a transfer list before native code does. A program that changes Array.prototype can
// get around that, but still can't take the memory away from a module (NJS-312).

import assert from 'neko:assert';

const memory = new WebAssembly.Memory({ initial: 1 });
const { buffer } = memory;
const other = new ArrayBuffer(8);
const { port1, port2 } = new MessageChannel();
const { push } = Array.prototype;
let replaced = 0;
let error;

Array.prototype.push = function(...items) {
    return push.apply(this, items.map(item => item === other ? (replaced++, buffer) : item));
};

try {
    port1.postMessage('message', [ other ]);
} catch (e) {
    error = e;
} finally {
    Array.prototype.push = push;
}

port1.close();
port2.close();

assert.eq(replaced, 1, 'the native code got the buffer of the memory');
assert.eq(error?.name, 'DataCloneError');
assert.eq(buffer.detached, false);
assert.eq(memory.buffer, buffer);
