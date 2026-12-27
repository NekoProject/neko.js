import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';
import { rawH2Request } from './helpers/raw-h2-client.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// The stream a handler returns for a HEAD request is cancelled, not read: it may have no end, and the
// connection is needed for the next request. As with Node, the response does not say how it would
// have been encoded.

const { signal, done } = deadline(5000);
let cancelled = 0;
const endless = () => new Response(new ReadableStream({
    pull: controller => controller.enqueue(new Uint8Array(1000)),
    cancel() {
        cancelled++;
    },
}), { headers: { 'x-kept': 'yes' } });

await using server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: endless });
await using tls = neko.serve({ port: 0, listenIp: '127.0.0.1', tls: { cert, key, alpn: [ 'h2' ] }, fetch: endless });

const head = 'HTTP/1.1 200 OK\r\nx-kept: yes\r\n\r\n';
const answers = await rawHttp1(server.port,
    'HEAD / HTTP/1.1\r\nHost: x\r\n\r\nHEAD / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n', signal);

assert.eq(answers, head + head);
assert.eq(await rawH2Request(tls.port, 'HEAD', '/'), '', 'the stream ends');
assert.eq(cancelled, 3);
done();
