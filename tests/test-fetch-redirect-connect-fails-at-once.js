// A redirect to an address that fails to connect at once must reject fetch().
// It was an uncaught error that ended the program.
import assert from 'neko:assert';

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response(null, { status: 302, headers: { location: 'http://255.255.255.255/' } }),
});

try {
    const error = await fetch(`http://127.0.0.1:${server.port}/`, { signal: AbortSignal.timeout(5000) }).catch(e => e);

    assert.ok(error instanceof TypeError, `a TypeError: ${error}`);
} finally {
    await server.close();
}
