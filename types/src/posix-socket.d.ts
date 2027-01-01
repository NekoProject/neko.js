/// <reference lib="esnext.disposable" />

/**
 * Provides access to most of the POSIX socket API.
 * It can be listened to with poll (libuv poll).
 *
 * As in C, calls such as `accept()` and `recv()` block the thread until they can go on. So
 * make them in a `Worker`, or once `poll()` says that the socket is ready.
 * `worker.terminate()` interrupts a call that waits, and closes the sockets of the Worker.
 * It doesn't wait for the peer then, even if a socket has `SO_LINGER`: the system sends the
 * rest in the background.
 *
 * NOTE: Not available on Windows.
 *
 * ```js
 * import { PosixSocket } from 'neko:posix-socket';
 *
 * const { AF_INET, SOCK_STREAM, IPPROTO_TCP } = PosixSocket.defines;
 * const sock = new PosixSocket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
 * const addr = PosixSocket.createSockaddrIn('127.0.0.1', 8080);
 * sock.bind(addr);
 * sock.listen(128);
 * ```
 *
 * @module neko:posix-socket
 */
declare module 'neko:posix-socket' {
    export class PosixSocket {
        constructor(domain: number, type: number, protocol: number);

        readonly info: {
            socket?: {domain: number, type: number, protocol: number}
        };
        readonly fileno: number;
        readonly polling: boolean;
        
        bind(addr: Uint8Array): void;
        connect(addr: Uint8Array): void;
        listen(backlog: number): void;
        accept(): PosixSocket;
        sendmsg(addr: Uint8Array|undefined, control: Uint8Array|undefined, flags: number, ...data: Uint8Array[]): number;
        recv(size: number): neko.NonSharedUint8Array;
        recvmsg(size: number): {data: neko.NonSharedUint8Array, addr: neko.NonSharedUint8Array};
        recvmsg(size: number, controllen: number): {data: neko.NonSharedUint8Array, addr: neko.NonSharedUint8Array, control: neko.NonSharedUint8Array};
        /**
         * Closes the socket. Idempotent. Throws in a callback of `poll()`, where the socket
         * stays open.
         *
         * Aliased as `Symbol.dispose`, so `using sock = new PosixSocket(...)`
         * closes the socket at scope exit.
         */
        close(): void;
        setopt(level: number, name: number, value: Uint8Array): void;
        /**
        * By default 128byte are reserved for the option, provide size argument for larger buffer or to save memory.
        */
        getopt(level: number, name: number, size?: number): neko.NonSharedUint8Array;
        read(size: number): neko.NonSharedUint8Array;
        write(data: Uint8Array): number;
        
        /**
         * Calls the callbacks whenever the socket is ready, until `stopPoll()`, `close()` or an
         * error. Another call replaces the callbacks.
         */
        poll(cbs: {
            all?: (events: number) => void,
            read?: (events: number) => void,
            write?: (events: number) => void,
            disconnect?: (events: number) => void,
            prioritized?: (events: number) => void,
            error?: (errcode: number) => void,
        }): void;
        /**
         * Stops polling. Does nothing if the socket is not polling. Throws in a callback of
         * `poll()`.
         */
        stopPoll(): void;

        static readonly defines: {
            AF_INET: number,
            AF_INET6: number,
            /** only on platforms supporting AF_NETLINK */
            AF_NETLINK: number,
            /** only on platforms supporting AF_PACKET */
            AF_PACKET: number,
            /** only on platforms supporting AF_UNIX */
            AF_UNIX: number,
            
            SOCK_STREAM: number,
            SOCK_DGRAM: number,
            SOCK_RAW: number,
            SOCK_SEQPACKET: number,
            SOCK_RDM: number,
            
            SOL_SOCKET: number,
            SOL_PACKET: number,
            SOL_NETLINK: number,
            
            SO_REUSEADDR: number,
            SO_KEEPALIVE: number,
            SO_LINGER: number,
            SO_BROADCAST: number,
            SO_OOBINLINE: number,
            SO_RCVBUF: number,
            SO_SNDBUF: number,
            SO_RCVTIMEO: number,
            SO_SNDTIMEO: number,
            SO_ERROR: number,
            SO_TYPE: number,
            SO_DEBUG: number,
            SO_DONTROUTE: number,
            SO_SNDBUFFORCE: number,
            SO_RCVBUFFORCE: number,
            SO_NO_CHECK: number,
            SO_PRIORITY: number,
            SO_BSDCOMPAT: number,
            SO_REUSEPORT: number,

            IPPROTO_IP: number,
            IPPROTO_IPV6: number,
            IPPROTO_ICMP: number,
            IPPROTO_TCP: number,
            IPPROTO_UDP: number,
        };
        static createFromFD(fd: number): PosixSocket;
        /**
         * Creates the address that `bind()`, `connect()` and `sendmsg()` take: a `sockaddr_in`
         * for an IPv4 address, a `sockaddr_in6` for an IPv6 address. Use it on a socket of the
         * same family, `AF_INET` or `AF_INET6`.
         *
         * @param ip IPv4 or IPv6 address. Names such as `localhost` are not looked up, they throw.
         */
        static createSockaddrIn(ip: string, port: number): neko.NonSharedUint8Array;
        static readonly pollEvents: {
            READABLE: number,
            WRITABLE: number,
            DISCONNECT: number,
            PRIORITIZED: number,
        };
        
        static indextoname(index: number): string;
        static nametoindex(name: string): number;
        
        /**
        * Caculates internet checksum: the 16-bit ones' complement of the ones' complement sum of all 16-bit words in the buffer.
        * Used in ipv4, udp, tcp, icmp...
        * @param buf
        */
        static checksum(buf: Uint8Array): number;
    }
    export interface PosixSocket extends Disposable {}
}
