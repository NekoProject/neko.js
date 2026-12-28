// An import over HTTP goes past the proxy for an IPv6 address in no_proxy, like fetch.

import assert from 'neko:assert';

import { createRefusingProxy } from './helpers/refusing-proxy.js';

let server;

try {
    server = neko.serve({
        listenIp: '::1',
        port: 0,
        fetch: () => new Response('export default "direct";', { headers: { 'Content-Type': 'text/javascript' } }),
    });
} catch {
    // This machine has no IPv6.
}

if (server) {
    const url = `http://[::1]:${server.port}/`;
    const proxy = await createRefusingProxy();
    const code = `import('${url}').then(m => m.default, () => 'refused').then(s => console.log(s))`;

    assert.eq(await proxy.eval(code, '::1'), 'direct');
    assert.eq(await proxy.eval(code, `[::1]:${server.port}`), 'direct');
    assert.eq(proxy.requests(), 0, 'nothing went to the proxy');

    assert.eq(await proxy.eval(code, '::2'), 'refused');
    assert.eq(proxy.requests(), 1, 'the proxy was asked');

    proxy.close();
    server.close();
}
