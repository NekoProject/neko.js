// The addresses that createSockaddrIn() makes for IPv6 and that recvmsg() returns are
// whole: a sockaddr_in6 is longer than a struct sockaddr.

import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

const isMacOS = navigator.userAgentData.platform === 'macOS';

// sin6_family, sin6_port, sin6_flowinfo, sin6_addr, sin6_scope_id
function expectedSockaddrIn6(ip, port) {
    const buf = new Uint8Array(28);

    // macOS has a length byte before the family.
    buf[isMacOS ? 1 : 0] = PosixSocket.defines.AF_INET6;
    new DataView(buf.buffer).setUint16(2, port);
    buf.set(ip, 8);

    return buf;
}

function hasIPv6() {
    try {
        neko.serve({ listenIp: '::1', port: 0, fetch: () => new Response() }).close();

        return true;
    } catch {
        return false;
    }
}

function bindRandomPort(sock) {
    for (let i = 0; ; i++) {
        const addr = PosixSocket.createSockaddrIn('::1', 49152 + Math.floor(Math.random() * 16384));

        try {
            sock.bind(addr);

            return addr;
        } catch (e) {
            if (i === 20 || !/Address already in use/.test(e.message)) {
                throw e;
            }
        }
    }
}

// The kernel fills in the length byte, createSockaddrIn() leaves it 0.
function assertSameAddr(actual, expected) {
    const start = isMacOS ? 1 : 0;

    assert.eq(actual.slice(start), expected.slice(start));
}

function testCreate() {
    const loopback = [ 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1 ];
    const other = [ 0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0xab, 0xcd, 0x12, 0x34 ];

    assert.eq(PosixSocket.createSockaddrIn('::1', 0), expectedSockaddrIn6(loopback, 0));
    assert.eq(PosixSocket.createSockaddrIn('2001:db8::abcd:1234', 8080), expectedSockaddrIn6(other, 8080));
}

function testUdp() {
    const { AF_INET6, SOCK_DGRAM } = PosixSocket.defines;
    using receiver = new PosixSocket(AF_INET6, SOCK_DGRAM, 0);
    using sender = new PosixSocket(AF_INET6, SOCK_DGRAM, 0);
    const receiverAddr = bindRandomPort(receiver);
    const senderAddr = bindRandomPort(sender);

    sender.sendmsg(receiverAddr, undefined, 0, Uint8Array.of(1, 2, 3));

    const request = receiver.recvmsg(16, 0);

    assert.eq(request.data, Uint8Array.of(1, 2, 3));
    assertSameAddr(request.addr, senderAddr);

    receiver.sendmsg(request.addr, undefined, 0, Uint8Array.of(4, 5));

    const answer = sender.recvmsg(16, 0);

    assert.eq(answer.data, Uint8Array.of(4, 5));
    assertSameAddr(answer.addr, receiverAddr);
}

function testTcp() {
    const { AF_INET6, SOCK_STREAM } = PosixSocket.defines;
    using listener = new PosixSocket(AF_INET6, SOCK_STREAM, 0);
    using client = new PosixSocket(AF_INET6, SOCK_STREAM, 0);
    const addr = bindRandomPort(listener);

    listener.listen(1);
    client.connect(addr);

    using accepted = listener.accept();

    client.write(Uint8Array.of(6, 7));
    assert.eq(accepted.recvmsg(16, 0).data, Uint8Array.of(6, 7));
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    testCreate();

    if (hasIPv6()) {
        testUdp();
        testTcp();
    }
}
