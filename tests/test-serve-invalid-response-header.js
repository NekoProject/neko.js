import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';

// Headers takes control characters in a value, but they can't be sent. The client gets a 500, as from
// a handler that throws: in Node setHeader() does.

const { signal, done } = deadline(5000);
const { promise: cancelled, resolve: cancel } = Promise.withResolvers();
const headers = { 'x-invalid': 'a\x01b' };
const fetchHandler = req =>
    new Response(req.url.endsWith('/streaming') ? new ReadableStream({ cancel }) : 'ok', { headers });

await using server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: fetchHandler });
await using tls = neko.serve({
    port: 0, listenIp: '127.0.0.1', tls: { cert, key, alpn: [ 'h2' ] }, fetch: fetchHandler,
});

for (const url of [ `http://127.0.0.1:${server.port}`, `https://127.0.0.1:${tls.port}` ]) {
    for (const path of [ '/buffered', '/streaming' ]) {
        const response = await fetch(url + path, { allowInsecure: true, signal });

        assert.eq(response.status, 500, url + path);
        assert.eq(await response.text(), 'Internal Server Error', url + path);
    }
}

await cancelled;
done();
