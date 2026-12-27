import { PosixSocket } from 'tjs:posix-socket';

const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
let first = true;

// Both sockets are writable right away.
for (let i = 0; i < 2; i++) {
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

    sock.bind(PosixSocket.createSockaddrIn('127.0.0.1', 0));
    sock.poll({
        async write() {
            if (first) {
                first = false;

                throw new Error('poll-callback-rejects');
            }

            tjs.exit(0);
        }
    });
}
