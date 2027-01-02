// A server can listen on a link-local address, and answer to the address that a message came from.
import assert from 'neko:assert';

import { linkLocalAddress } from './helpers/link-local-address.js';

if (linkLocalAddress) {
    const server = await neko.listen('udp', linkLocalAddress, 0);
    const { readable, writable, localAddress, localPort } = await server.opened;

    assert.eq(localAddress, linkLocalAddress);

    const client = await neko.connect('udp', localAddress, localPort);
    const { readable: answers, writable: questions } = await client.opened;

    await questions.getWriter().write({ data: new Uint8Array([ 1 ]) });

    const { value: { remoteAddress, remotePort } } = await readable.getReader().read();

    assert.eq(remoteAddress, linkLocalAddress);
    await writable.getWriter().write({ data: new Uint8Array([ 2 ]), remoteAddress, remotePort });
    assert.eq((await answers.getReader().read()).value.data[0], 2);

    client.close();
    server.close();
}
