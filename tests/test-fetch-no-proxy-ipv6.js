// An IPv6 address in no_proxy, with and without brackets. It only has a port behind
// brackets: "::1:8080" is an address of its own.

import assert from 'neko:assert';

import { createRefusingProxy } from './helpers/refusing-proxy.js';

let server;

try {
    server = neko.serve({ listenIp: '::1', port: 0, fetch: () => new Response('direct') });
} catch {
    // This machine has no IPv6.
}

if (server) {
    const { port } = server;
    const proxy = await createRefusingProxy();
    const code = `fetch('http://[::1]:${port}/').then(r => r.text(), () => 'refused').then(s => console.log(s))`;

    const direct = [
        '::1',
        '[::1]',
        `[::1]:${port}`,
        '0:0:0:0:0:0:0:1',
        '[0:0::0001]',
        'example.com, ::1',
    ];
    const proxied = [
        '::2',
        '[::2]',
        `[::2]:${port}`,
        `[::1]:${port - 1}`,
        '::1:8080',
        '[::1',
        '[::1]x',
    ];

    const results = await Promise.all([ ...direct, ...proxied ].map(entry => proxy.eval(code, entry)));

    direct.forEach((entry, i) => assert.eq(results[i], 'direct', entry));
    proxied.forEach((entry, i) => assert.eq(results[direct.length + i], 'refused', entry));
    assert.eq(proxy.requests(), proxied.length, 'only those went to the proxy');

    proxy.close();
    server.close();
}
