// libwebsockets took the address with its interface for the name of an interface.
import assert from 'neko:assert';

import { linkLocalAddress } from './helpers/link-local-address.js';

if (linkLocalAddress) {
    await using server = neko.serve({ listenIp: linkLocalAddress, fetch: () => new Response('hello') });

    // No URL can have such an address.
    const client = await neko.connect('tcp', linkLocalAddress, server.port);
    const { readable, writable } = await client.opened;

    await writable.getWriter().write(new TextEncoder().encode('GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));

    const answer = await new Response(readable).text();

    assert.ok(answer.startsWith('HTTP/1.1 200 ') && answer.endsWith('\r\n\r\nhello'), answer);
    client.close();
}
