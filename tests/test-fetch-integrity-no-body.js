import assert from 'neko:assert';

// Without a body there is nothing to check, so fetch() fails, even if the integrity option
// has no hash that it knows. An empty body is one.

const empty = `sha256-${new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(0))).toBase64()}`;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: request => {
        const status = Number(new URL(request.url).pathname.slice(1));

        return new Response(status === 200 ? '' : null, { status });
    },
});
const url = `http://127.0.0.1:${server.port}`;

try {
    assert.eq(await (await fetch(`${url}/200`, { integrity: empty })).text(), '');

    for (const integrity of [ empty, 'garbage' ]) {
        assert.ok(await fetch(`${url}/204`, { integrity }).catch(e => e) instanceof TypeError, `204, ${integrity}`);
        assert.ok(await fetch(`${url}/304`, { integrity }).catch(e => e) instanceof TypeError, `304, ${integrity}`);
        assert.ok(await fetch(`${url}/200`, { method: 'HEAD', integrity }).catch(e => e) instanceof TypeError, `HEAD, ${integrity}`);
        assert.ok(await fetch('data:,', { method: 'HEAD', integrity }).catch(e => e) instanceof TypeError, `data:, ${integrity}`);
    }
} finally {
    await server.close();
}
