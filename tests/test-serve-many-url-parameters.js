import assert from 'neko:assert';

// lws keeps each parameter of a query it decodes like a header of its own, and has room for about a
// hundred of them.

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new Response(new URL(req.url).searchParams.size),
});

const query = Array.from({ length: 300 }, (_, i) => `p${i}=${i}`).join('&');

assert.eq(await (await fetch(`http://127.0.0.1:${server.port}/?${query}`)).text(), '300');
