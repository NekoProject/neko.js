// The error names the reason. On Windows, it was `wsaerrno 0`.
import assert from 'neko:assert';

const server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: () => new Response('ok') });
const { port } = server;

await server.close();

for (const url of [ `http://127.0.0.1:${port}/`, `https://127.0.0.1:${port}/` ]) {
    const error = await fetch(url).catch(e => e);

    assert.ok(error instanceof TypeError, `a TypeError: ${error}`);
    assert.ok(/^Network request failed: conn fail: (WSA)?ECONNREFUSED$/.test(error.message), `${url}: ${error.message}`);
}
