import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';
import { requestThenEnd } from './helpers/request-then-end.js';

// A client that says over TLS, in the middle of an upload, that it has ended its side gets the answer, and then the
// end of the connection. Its FIN never comes, as a proxy in between keeps it, and the server must not wait for that.

const REQUEST = 'POST / HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n';
const { signal, done } = deadline(4000);
const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch(req) {
        req.text().catch(() => {});

        return new Response('too much', { status: 413 });
    },
});
const proxy = await neko.listen('tcp', '127.0.0.1', 0);
const { readable, localPort } = await proxy.opened;
const answer = requestThenEnd(localPort, REQUEST, { tls: true });
const { value: client } = await readable.getReader().read();
const upstream = await neko.connect('tcp', '127.0.0.1', server.port);
const [ down, up ] = await Promise.all([ client.opened, upstream.opened ]);

down.readable.pipeTo(up.writable, { preventClose: true }).catch(() => {});
up.readable.pipeTo(down.writable).catch(() => {});

assert.ok((await Promise.race([ answer, aborted ])).endsWith('\r\n\r\ntoo much'));
client.close();
upstream.close();
proxy.close();
done();
