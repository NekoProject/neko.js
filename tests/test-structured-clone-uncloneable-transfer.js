import assert from 'neko:assert';

// If the message can't be copied, nothing in the transfer list is transferred.

const { port1, port2 } = new MessageChannel();
const buffer = new ArrayBuffer(8);
const message = { buffer, response: new Response('') };

assert.throws(() => structuredClone(message, { transfer: [ buffer ] }), { name: 'DataCloneError' });
assert.throws(() => port1.postMessage(message, [ buffer ]), { name: 'DataCloneError' });
assert.eq(buffer.byteLength, 8);

port1.close();
port2.close();
