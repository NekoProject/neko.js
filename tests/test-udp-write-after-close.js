// Writing to a UDPSocket after close() sent the message all the same, from a new
// socket that nothing closed.
import assert from 'neko:assert';

import { openFds } from './helpers/open-fds.js';

const receiver = new UDPSocket({ localAddress: '127.0.0.1' });
const { readable, localAddress: remoteAddress, localPort: remotePort } = await receiver.opened;
const fds = await openFds();

for (const [ options, address ] of [
    [ { localAddress: '127.0.0.1' }, { remoteAddress, remotePort } ],
    [ { remoteAddress, remotePort }, {} ],
]) {
    const socket = new UDPSocket(options);
    const writer = (await socket.opened).writable.getWriter();

    socket.close();

    for (const data of [ 'first', 'second' ]) {
        const error = await writer.write({ data: new TextEncoder().encode(data), ...address }).then(() => null, e => e);

        assert.ok(error, `the ${data} write fails with ${Object.keys(options)}`);
    }
}

assert.eq(await openFds(), fds, 'no file descriptor is left open');

const sender = new UDPSocket({ remoteAddress, remotePort });

await (await sender.opened).writable.getWriter().write({ data: new TextEncoder().encode('open') });

const { value } = await readable.getReader().read();

assert.eq(new TextDecoder().decode(value.data), 'open', 'only the message of the open socket arrives');

sender.close();
receiver.close();
