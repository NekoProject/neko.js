import { PosixSocket } from 'neko:posix-socket';

export const isMacOS = navigator.userAgentData.platform === 'macOS';

/**
 * Creates the address of a Unix socket: the path, filled up with `x` until the address has `length` bytes, and a
 * zero byte. Use a relative path, because the path of a temporary directory can be too long.
 */
export function createSockaddrUn(path, length = path.length + 3) {
    const { AF_UNIX } = PosixSocket.defines;
    const addr = new Uint8Array(length);

    if (isMacOS) {
        addr[0] = length;
        addr[1] = AF_UNIX;
    } else {
        new Uint16Array(addr.buffer, 0, 1)[0] = AF_UNIX;
    }

    new TextEncoder().encodeInto(path.padEnd(length - 3, 'x'), addr.subarray(2));

    return addr;
}
