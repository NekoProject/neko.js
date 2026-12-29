// Requests that arrive together on an HTTP/2 connection reach the handler in the order the
// client sent them. The last used to be the first.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';
import { frame } from './helpers/raw-h2-server.js';

const REQUESTS = 20; // neko.serve allows 24 at once
const HEADERS = 0x1;
const SETTINGS = 0x4;
const END_STREAM_AND_HEADERS = 0x5;

const encoder = new TextEncoder();
// An HPACK literal without indexing, its name from the static table (RFC 7541 §6.2.2).
const literal = (nameIndex, value) => [ nameIndex, value.length, ...encoder.encode(value) ];

const ids = Array.from({ length: REQUESTS }, (_, i) => i);
const { signal, done } = deadline(20000);
const allArrived = Promise.withResolvers();
const order = [];

signal.addEventListener('abort', () => allArrived.reject(signal.reason));

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch(req) {
        if (order.push(Number(new URL(req.url).search.slice(1))) === REQUESTS) {
            allArrived.resolve();
        }

        return new Response('ok');
    },
});
const conn = await neko.connect('tls', '127.0.0.1', server.port, { alpn: [ 'h2' ], verifyPeer: false });
const { writable } = await conn.opened;

await writable.getWriter().write(new Uint8Array([
    ...encoder.encode('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'),
    ...frame(SETTINGS, 0, 0),
    ...ids.flatMap(i => [ ...frame(HEADERS, END_STREAM_AND_HEADERS, 1 + 2 * i, new Uint8Array([
        0x82, // :method GET
        0x87, // :scheme https
        ...literal(4, `/?${i}`), // :path
        ...literal(1, `127.0.0.1:${server.port}`), // :authority
    ])) ]),
]));
await allArrived.promise;

assert.eq(order, ids);

done();
conn.close();
