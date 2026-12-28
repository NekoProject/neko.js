// A UDPSocket that was closed before it was open bound a new socket, which nothing
// closed and which kept the program running.
import assert from 'neko:assert';

import { openFds } from './helpers/open-fds.js';

const fds = await openFds();

for (const options of [ { localAddress: '127.0.0.1' }, { remoteAddress: '127.0.0.1', remotePort: 9 } ]) {
    const socket = new UDPSocket(options);

    socket.close();

    const error = await socket.opened.then(() => null, e => e);

    assert.ok(error, `it does not open with ${Object.keys(options)}`);
    await socket.closed;
}

assert.eq(await openFds(), fds, 'no file descriptor is left open');
