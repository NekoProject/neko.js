import assert from 'neko:assert';

// The same for bodies that come over the network: the response of fetch(), and the
// request that a handler of neko.serve gets in pieces.

async function changeOneReadOther(object) {
    const clone = object.clone();

    for await (const chunk of object.body) {
        chunk.fill(65);
    }

    return clone.text();
}

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => new Response(await changeOneReadOther(req)),
});
const body = 'body '.repeat(10000);

try {
    const response = await fetch(`http://127.0.0.1:${server.port}/`, {
        method: 'POST',
        body: new Blob([ body ]).stream(),
        duplex: 'half',
    });

    assert.eq(await changeOneReadOther(response), body);
} finally {
    await server.close();
}
