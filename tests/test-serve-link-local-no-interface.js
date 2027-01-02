// Windows listens on a link-local address without its interface, and other systems refuse it. neko.serve() refused
// it on Windows, too, as libwebsockets had looked for the interface itself and passed on a wrong number.
import assert from 'neko:assert';

import { linkLocalAddress } from './helpers/link-local-address.js';

if (linkLocalAddress) {
    const [ address ] = linkLocalAddress.split('%');
    const listens = await neko.listen('tcp', address, 0).then(server => (server.close(), true), () => false);
    let server;

    try {
        server = neko.serve({ listenIp: address, fetch: () => new Response() });
    } catch (e) {
        assert.ok(e.code, `${e}`);
    }

    assert.eq(server !== undefined, listens);
    await server?.close();
}
