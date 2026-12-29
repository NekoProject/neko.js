// close() throws in a poll callback, but the socket can still be closed later: that call
// used to do nothing.
import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

async function testCloseInCallback() {
    const { AF_INET, SOCK_DGRAM, SOL_SOCKET, SO_TYPE } = PosixSocket.defines;
    const { promise, resolve } = Promise.withResolvers();
    const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

    sock.poll({
        write() {
            try {
                sock.close();
                resolve();
            } catch (error) {
                resolve(error);
            }
        }
    });

    const error = await promise;

    assert.eq(error?.message, 'cannot close socket during poll callback');

    sock.close();
    assert.throws(() => sock.getopt(SOL_SOCKET, SO_TYPE, 4), { message: 'Socket closed' });
    sock.close();
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    await testCloseInCallback();
}
