import assert from 'tjs:assert';
import { PosixSocket } from 'tjs:posix-socket';

// There is no getsockname(), so the port cannot be left to the system.
function bindRandomPort(sock) {
    for (let attempt = 1; ; attempt++) {
        const port = 49152 + Math.floor(Math.random() * (65536 - 49152));
        const addr = PosixSocket.createSockaddrIn('127.0.0.1', port);

        try {
            sock.bind(addr);

            return addr;
        } catch (e) {
            if (attempt === 20 || !/Address already in use/.test(e.message)) {
                throw e;
            }
        }
    }
}

function testMethod(method) {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    using sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);
    const addr = bindRandomPort(sock);
    const data = new Uint8Array([ 1, 2, 3, 4 ]);

    for (const size of [ 16, 4, 2 ]) {
        sock.sendmsg(addr, undefined, 0, data);
        assert.eq(sock[method](size), data.slice(0, size), `${method}(${size})`);
    }

    assert.throws(() => sock[method](0), TypeError, `${method}(0)`);
}

const MSG_PEEK = 0x2;
const MSG_TRUNC = 0x20;

// On Linux, recv() then gives the length of the whole datagram, not of what it wrote.
function testTruncFlag() {
    const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
    using sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);
    const addr = bindRandomPort(sock);

    sock.sendmsg(addr, undefined, 0, new Uint8Array([ 1, 2, 3, 4 ]));
    assert.eq(sock.recv(2, MSG_TRUNC), new Uint8Array([ 1, 2 ]));
}

// On Linux, TCP then drops the data and writes nothing to the buffer.
function testTruncFlagOverTcp() {
    const { AF_INET, SOCK_STREAM } = PosixSocket.defines;
    using server = new PosixSocket(AF_INET, SOCK_STREAM, 0);
    const addr = bindRandomPort(server);

    server.listen(1);

    using client = new PosixSocket(AF_INET, SOCK_STREAM, 0);

    client.connect(addr);

    using peer = server.accept();
    const size = 512;

    client.write(new Uint8Array(size).fill(7));

    for (const flags of [ MSG_PEEK | MSG_TRUNC, MSG_TRUNC ]) {
        // New memory is often zero anyway, so leave freed blocks with other contents for recv() to reuse.
        for (let i = 0; i < 200; i++) {
            new Uint8Array(size).fill(0xab);
        }

        assert.eq(peer.recv(size, flags), new Uint8Array(size), `flags ${flags}`);
    }

    client.write(new Uint8Array([ 1, 2, 3, 4 ]));
    assert.eq(peer.recv(size), new Uint8Array([ 1, 2, 3, 4 ]), 'after MSG_TRUNC');
}

// tjs:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    testMethod('recv');
    testMethod('read');
}

if (navigator.userAgentData.platform === 'Linux') {
    testTruncFlag();
    testTruncFlagOverTcp();
}
