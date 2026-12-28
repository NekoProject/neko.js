// createSockaddrIn() used to return an address of zeros for a text that is not an IP
// address. Linux takes that for 0.0.0.0, so bind() listened on every interface.

import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    for (const ip of [ 'localhost', '', '127.0.0', '::1::', '[::1]', undefined ]) {
        assert.throws(() => PosixSocket.createSockaddrIn(ip, 0), { code: 'EAFNOSUPPORT' }, String(ip));
    }

    for (const port of [ 65536, -1, 80.5, NaN ]) {
        assert.throws(() => PosixSocket.createSockaddrIn('127.0.0.1', port), { name: 'TypeError' }, String(port));
    }

    const error = new Error('no port');
    const port = {
        valueOf() {
            throw error;
        }
    };

    assert.throws(() => PosixSocket.createSockaddrIn('127.0.0.1', port), { message: 'no port' });
}
