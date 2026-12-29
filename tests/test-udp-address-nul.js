// The datagram would go to the address before the null byte.
import assert from 'neko:assert';

const address = '127.0.0.1\0.trusted.example';
const data = new Uint8Array([ 1 ]);

async function assertRefused(name, promise) {
    const error = await promise.then(() => null, e => e);

    assert.ok(error instanceof TypeError, `${name}: ${error}`);
}

await assertRefused('remoteAddress', new UDPSocket({ remoteAddress: address, remotePort: 9 }).opened);
await assertRefused('localAddress', new UDPSocket({ localAddress: address }).opened);
await assertRefused('neko.connect()', neko.connect('udp', address, 9));

const socket = new UDPSocket({ localAddress: '127.0.0.1' });
const { writable, multicastController } = await socket.opened;
const writer = writable.getWriter();

await assertRefused('remoteAddress of a message', writer.write({ data, remoteAddress: address, remotePort: 9 }));

const joined = await multicastController.joinGroup('224.0.0.251\0.trusted.example').then(() => null, e => e);

assert.eq(joined?.name, 'NetworkError', `joinGroup(): ${joined}`);
assert.eq(multicastController.joinedGroups.length, 0);

socket.close();
