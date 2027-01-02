// What follows the '%' was ignored, and most systems don't listen on a link-local address without its interface.
import assert from 'neko:assert';

import { linkLocalAddress } from './helpers/link-local-address.js';

if (linkLocalAddress) {
    const server = await neko.listen('tcp', linkLocalAddress, 0);
    const { readable, localAddress, localPort } = await server.opened;

    assert.eq(localAddress, linkLocalAddress);

    const client = await neko.connect('tcp', localAddress, localPort, { bindAddr: { ip: linkLocalAddress, port: 0 } });
    const { value: accepted } = await readable.getReader().read();

    assert.eq((await client.opened).remoteAddress, linkLocalAddress);
    assert.eq((await accepted.opened).remoteAddress, linkLocalAddress);

    client.close();
    accepted.close();
    server.close();
}
