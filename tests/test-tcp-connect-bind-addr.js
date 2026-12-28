import assert from 'neko:assert';

const server = await neko.listen('tcp', '127.0.0.1', 0);
const { readable, localPort } = await server.opened;
const accepted = readable.getReader();

async function connectFrom(bindAddr) {
    const client = await neko.connect('tcp', '127.0.0.1', localPort, { bindAddr });
    const info = await client.opened;
    const { value: peer } = await accepted.read();
    const seen = await peer.opened;

    assert.eq(seen.remoteAddress, info.localAddress, 'the server sees the address the client reports');
    assert.eq(seen.remotePort, info.localPort, 'the server sees the port the client reports');

    client.close();
    peer.close();

    return info;
}

// A port that was free a moment ago.
const other = await neko.listen('tcp', '127.0.0.1', 0);
const { localPort: freePort } = await other.opened;

other.close();
await other.closed;

const fromPort = await connectFrom({ ip: '127.0.0.1', port: freePort });

assert.eq(fromPort.localAddress, '127.0.0.1');
assert.eq(fromPort.localPort, freePort, 'the connection comes from the port asked for');

// macOS only has 127.0.0.1 unless the others are added by hand.
if (navigator.userAgentData.platform !== 'macOS') {
    const fromAddress = await connectFrom({ ip: '127.0.0.2', port: 0 });

    assert.eq(fromAddress.localAddress, '127.0.0.2', 'the connection comes from the address asked for');
    assert.ok(fromAddress.localPort > 0, 'the system chooses a port for 0');
}

server.close();
