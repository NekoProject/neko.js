import { PosixSocket } from 'tjs:posix-socket';

const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

sock.bind(PosixSocket.createSockaddrIn('127.0.0.1', 0));
sock.poll({
    write() {
        throw new Error('poll-callback-throws');
    }
});

// Reached only if the error doesn't stop the program.
setTimeout(() => tjs.exit(0), 1000);
