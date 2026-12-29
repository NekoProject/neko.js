import assert from 'neko:assert';

const socket = new UDPSocket({ remoteAddress: '127.0.0.1', remotePort: 9 });
const writer = (await socket.opened).writable.getWriter();
const error = await writer.write({ data: new Uint8Array(70000) }).then(() => null, e => e);

assert.eq(error?.code, 'EMSGSIZE', 'a message that does not fit into a datagram fails');
assert.eq(await writer.closed.catch(e => e), error, 'closed rejects with the same error');

socket.close();
