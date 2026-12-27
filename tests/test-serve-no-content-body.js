import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';
import { rawH2Request } from './helpers/raw-h2-client.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// Neither a 204 nor a 304 has a body. A client would take one for the start of the next response, so what
// the handler gives is not sent. As with Node.

const { signal, done } = deadline(5000);
let cancelled = 0;

function fetchHandler(req) {
    const [ , status, kind ] = new URL(req.url).pathname.split('/');
    const body = kind === 'streaming' ? new ReadableStream({
        pull: controller => controller.enqueue(new TextEncoder().encode('body')),
        cancel() {
            cancelled++;
        },
    }) : 'body';

    // The constructor may refuse a body for these, but the headers of a response can come from anywhere.
    const response = new Response(body, { headers: { 'content-type': 'x/y', 'content-length': '4' } });

    Object.defineProperty(response, 'status', { value: Number(status) });

    return response;
}

await using server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: fetchHandler });
await using tls = neko.serve({
    port: 0, listenIp: '127.0.0.1', tls: { cert, key, alpn: [ 'h2' ] }, fetch: fetchHandler,
});

for (const status of [ 204, 304 ]) {
    for (const kind of [ 'buffered', 'streaming' ]) {
        const path = `/${status}/${kind}`;
        const answers = await rawHttp1(server.port, `GET ${path} HTTP/1.1\r\nHost: x\r\n\r\n` +
            `GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`, signal);
        const length = status === 304 ? 'content-length: 4\r\n' : '';

        assert.eq(answers.replace(/^(HTTP\/1.1 \d+) .*/gm, '$1'),
            `HTTP/1.1 ${status}\ncontent-type: x/y\r\n${length}\r\n`.replace('\n', '\r\n').repeat(2), path);
        assert.eq(await rawH2Request(tls.port, 'GET', path), '', `${path}, HTTP/2`);
    }
}

assert.eq(cancelled, 6, 'streams cancelled');
done();
