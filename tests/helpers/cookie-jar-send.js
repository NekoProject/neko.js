// Fixture for test-fetch-cookie-jar-read-locked.js. Prints the Cookie header
// that a server gets with a request.
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new Response(req.headers.get('cookie') ?? ''),
});

console.log(await (await fetch(`http://127.0.0.1:${server.port}/`, { credentials: 'include' })).text());
await server.close();
