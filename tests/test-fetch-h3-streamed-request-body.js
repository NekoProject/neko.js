import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// A ReadableStream body goes out without a content-length. neko.serve has to get all of it over
// HTTP/3 too.

const versions = [];

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    http3: true,
    tls: { cert, key },
    async fetch(req, { httpVersion }) {
        versions.push(httpVersion);

        return new Response(await req.text());
    },
});
const url = `https://127.0.0.1:${server.port}/`;

// The answer over HTTP/2 says that there is HTTP/3. The next connection uses it, so wait for this one
// to be closed for being idle.
await (await fetch(url, { allowInsecure: true })).text();
await new Promise(resolve => setTimeout(resolve, 6500));

const text = 'streamed '.repeat(40000);
const response = await fetch(url, {
    method: 'POST',
    duplex: 'half',
    body: new Blob([ text ]).stream(),
    allowInsecure: true,
});

assert.eq((await response.text()) === text, true, 'the body arrives whole');
assert.eq(versions.join(), '2,3', 'it went over HTTP/3');
