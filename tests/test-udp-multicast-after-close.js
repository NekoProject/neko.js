// Joining a multicast group after close() did so on a new socket that nothing closed.
import assert from 'neko:assert';

import { openFds } from './helpers/open-fds.js';

const fds = await openFds();
const socket = new UDPSocket({ localAddress: '0.0.0.0' });
const { multicastController } = await socket.opened;

socket.close();

for (const method of [ 'joinGroup', 'leaveGroup' ]) {
    const error = await multicastController[method]('239.255.0.1').then(() => null, e => e);

    assert.eq(error?.name, 'NetworkError', `${method}() fails`);
}

assert.eq(multicastController.joinedGroups.length, 0, 'it is in no group');
assert.eq(await openFds(), fds, 'no file descriptor is left open');
