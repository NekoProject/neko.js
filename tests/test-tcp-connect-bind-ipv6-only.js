import assert from 'neko:assert';

const server = await neko.listen('tcp', '127.0.0.1', 0);
const { localPort } = await server.opened;

function connect(ipv6Only) {
    return neko.connect('tcp', '::ffff:127.0.0.1', localPort, { bindAddr: { ip: '::', port: 0 }, ipv6Only });
}

let both;

try {
    both = await connect(false);
} catch {
    // This machine has no IPv6.
}

if (both) {
    both.close();

    let error;

    try {
        const socket = await connect(true);

        socket.close();
    } catch (e) {
        error = e;
    }

    assert.ok(error, 'an IPv6-only socket does not reach an IPv4 address');
}

server.close();
