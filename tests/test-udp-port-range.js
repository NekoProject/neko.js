// The port of a datagram's target used to be cut to 16 bits, so it went to another port.

import assert from 'neko:assert';

async function assertOutOfRange(promise, description) {
    const error = await promise.then(() => null, e => e);

    assert.eq(String(error), 'TypeError: port must be an integer between 0 and 65535', description);
}

const receiver = await neko.listen('udp', '127.0.0.1', 0);
const { localPort, readable } = await receiver.opened;
const wrapping = localPort + 65536;

for (const host of [ '127.0.0.1', '::1', 'localhost' ]) {
    for (const port of [ wrapping, localPort - 65536, localPort + 0.5, NaN, String(wrapping), 'x' ]) {
        await assertOutOfRange(neko.connect('udp', host, port), `connect to ${host}, ${port}`);
    }
}

const socket = new UDPSocket({ remoteAddress: '127.0.0.1', remotePort: wrapping });

await assertOutOfRange(socket.opened, 'opened of a UDPSocket');
await assertOutOfRange(socket.closed, 'closed of a UDPSocket');

const unconnected = await neko.listen('udp', '127.0.0.1', 0);
const unconnectedWriter = (await unconnected.opened).writable.getWriter();

unconnectedWriter.write({ data: Uint8Array.of(1), remoteAddress: '127.0.0.1', remotePort: wrapping }).catch(() => {});
await assertOutOfRange(unconnectedWriter.closed, 'a datagram with its own target');
unconnected.close();

// A string with a number in it is fine, as in Node.js.
const sender = await neko.connect('udp', '127.0.0.1', String(localPort));
const senderInfo = await sender.opened;

assert.eq(senderInfo.remotePort, localPort);
await senderInfo.writable.getWriter().write({ data: Uint8Array.of(2) });

const { value } = await readable.getReader().read();

assert.deepEqual([ ...value.data ], [ 2 ], 'nothing else has arrived');
sender.close();
receiver.close();
