import assert from 'neko:assert';

import { gzip } from './helpers/gzip.js';

// A response that was checked is like any other. fetch() resolves once all of the body has
// arrived, and checks it as the program gets it: after redirects, and decompressed.

const content = 'console.log("plugin");\n';
const integrity = `sha256-${new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))).toBase64()}`;
const compressed = await gzip(content);
let finished = false;

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async request => {
        switch (new URL(request.url).pathname) {
            case '/redirect':
                return new Response('moved', { status: 302, headers: { location: '/gzip' } });
            case '/gzip':
                return new Response(compressed, { headers: { 'content-encoding': 'gzip', 'x-a': 'b' } });
            case '/error':
                return new Response(content, { status: 500 });
            default:
                return new Response(new ReadableStream({
                    async start(controller) {
                        controller.enqueue(new TextEncoder().encode(content.slice(0, 5)));
                        await new Promise(resolve => setTimeout(resolve, 100));
                        finished = true;
                        controller.enqueue(new TextEncoder().encode(content.slice(5)));
                        controller.close();
                    },
                }));
        }
    },
});
const url = `http://127.0.0.1:${server.port}`;

try {
    const response = await fetch(`${url}/redirect`, { integrity });

    assert.eq(response.status, 200);
    assert.eq(response.url, `${url}/gzip`);
    assert.eq(response.redirected, true);
    assert.eq(response.headers.get('x-a'), 'b');
    assert.eq(response.bodyUsed, false);

    const clone = response.clone();

    assert.eq(await response.text(), content, 'after a redirect, decompressed');
    assert.eq(await clone.text(), content, 'a clone');
    assert.eq(response.bodyUsed, true);

    const streamed = await fetch(`${url}/stream`, { integrity });

    assert.ok(finished, 'the whole body has arrived');

    const chunks = [];

    for await (const chunk of streamed.body) {
        chunks.push(chunk);
    }

    assert.eq(await new Blob(chunks).text(), content, 'read as a stream');

    const error = await fetch(`${url}/error`, { integrity });

    assert.eq(error.status, 500, 'an error status is no failure');
    assert.eq(await error.text(), content);

    for (const [ path, redirect, body ] of [ [ '/redirect', 'manual', 'moved' ], [ '/redirect', 'follow', content ] ]) {
        const digest = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(body));
        const options = { redirect, integrity: `sha512-${new Uint8Array(digest).toBase64()}` };

        assert.eq(await (await fetch(url + path, options)).text(), body, `redirect: ${redirect}`);
    }
} finally {
    await server.close();
}
