// While a socket sends the memory of a module, JS can write to it like the module does. The
// ArrayBuffers of JS itself are immutable during that time (NJS-312).

import assert from 'neko:assert';

const server = new TCPServerSocket('127.0.0.1');
const { readable, localPort } = await server.opened;
const accepted = readable.getReader();
const client = new TCPSocket('127.0.0.1', localPort);
const writer = (await client.opened).writable.getWriter();
const { value: peer } = await accepted.read();

await peer.opened;

const memory = new WebAssembly.Memory({ initial: 256 });
const bytes = new Uint8Array(memory.buffer);

// On Windows this one is done right away.
const writing = writer.write(bytes).catch(() => {});

bytes[0] = 1;
bytes.set([ 2 ], 1);
bytes.fill(3, 2, 3);
new DataView(memory.buffer).setUint8(3, 4);
new TextEncoder().encodeInto('5', bytes.subarray(4));
assert.deepEqual([ ...bytes.subarray(0, 5) ], [ 1, 2, 3, 4, 0x35 ]);
assert.eq(memory.buffer.immutable, false);
assert.throws(() => memory.buffer.transfer(), TypeError);
assert.throws(() => structuredClone(memory.buffer, { transfer: [ memory.buffer ] }), DOMException);
assert.eq(bytes.length, 256 * 65536, 'nothing took the memory away');

peer.close();
client.close();
server.close();
await writing;
