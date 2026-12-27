// Fixture for test-fetch-cookie-expires-*.js, a process of its own for the cookie jar and
// the time zone. Has a server set the cookies in COOKIES (a JSON list of Set-Cookie headers,
// one response for each), and prints the names of those that a later request has.

let sent;

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const cookie = new URL(req.url).searchParams.get('set');

        sent = req.headers.get('cookie') ?? '';

        return new Response(null, cookie ? { headers: { 'set-cookie': cookie } } : {});
    },
});
const url = `http://127.0.0.1:${server.port}/`;

for (const cookie of JSON.parse(neko.env.COOKIES)) {
    await fetch(`${url}?set=${encodeURIComponent(cookie)}`, { credentials: 'include' });
}

await fetch(url, { credentials: 'include' });
console.log(sent.split('; ').map(pair => pair.split('=')[0]).sort().join(' '));
await server.close();
