import assert from 'neko:assert';

// Code written for runtimes without bytes() defines it with arrayBuffer().
// arrayBuffer() must not call it back.

async function bytes() {
    return new Uint8Array(await this.arrayBuffer());
}

for (const { prototype } of [ Response, Request, Blob ]) {
    prototype.bytes = bytes;
}

const targets = {
    Response: new Response('ab'),
    Request: new Request('http://localhost/', { method: 'POST', body: 'ab' }),
    Blob: new Blob([ 'ab' ]),
};

for (const [ name, target ] of Object.entries(targets)) {
    assert.eq([ ...await target.bytes() ], [ 0x61, 0x62 ], name);
}

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => new Response(await req.bytes()),
});

const r = await fetch(`http://127.0.0.1:${server.port}/`, { method: 'POST', body: 'data' });

assert.eq(await r.text(), 'data', 'fetch() with a body');

await server.close();
