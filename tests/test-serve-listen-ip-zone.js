// As in Node.js, any IPv6 address may have an interface after it. Only link-local ones need it, so this also
// tests it where there are none.
import assert from 'neko:assert';

let server;

try {
    server = neko.serve({ listenIp: '::1', fetch: () => new Response() });
} catch {
    // This machine has no IPv6.
}

if (server) {
    await server.close();
    server = neko.serve({ listenIp: '::1%lo', fetch: () => new Response('hello') });
    assert.eq(await (await fetch(`http://[::1]:${server.port}/`)).text(), 'hello');
    await server.close();
}
