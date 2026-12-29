// The trailers of an upload can arrive when the server has answered it already and is done with its stream.
// They used to end the connection once more than 8 other streams had closed since.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { frame } from './helpers/raw-h2-server.js';
import { readH2Frames } from './helpers/read-h2-frames.js';

const UPLOADS = 20;

const DATA = 0x0, HEADERS = 0x1, SETTINGS = 0x4, GOAWAY = 0x7;
const END_STREAM = 0x1, ACK = 0x1, END_HEADERS = 0x4;

const encoder = new TextEncoder();

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: () => new Response('answered'),
});
const connection = await neko.connect('tls', '127.0.0.1', server.port, { alpn: [ 'h2' ], verifyPeer: false });
const { readable, writable } = await connection.opened;
const writer = writable.getWriter();
const uploads = Array.from({ length: UPLOADS }, (_, i) => 2 * i + 1);
const last = 2 * UPLOADS + 1;

const text = s => [ s.length, ...encoder.encode(s) ];
const request = method => new Uint8Array([
    method, 0x87 /* :scheme https */, 0x84 /* :path / */, 1 /* :authority */, ...text('x'),
]);
const trailers = new Uint8Array([ 0, ...text('x-checksum'), ...text('abc') ]);

await writer.write(encoder.encode('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'));
await writer.write(frame(SETTINGS, 0, 0));

for (const sid of uploads) {
    await writer.write(frame(HEADERS, END_HEADERS, sid, request(0x83 /* :method POST */)));
}

const answered = new Set();

for await (const { type, flags, sid } of readH2Frames(readable)) {
    assert.ok(type !== GOAWAY, 'the server keeps the connection');

    if (type === SETTINGS && !(flags & ACK)) {
        await writer.write(frame(SETTINGS, ACK, 0));
    } else if ((type === HEADERS || type === DATA) && flags & END_STREAM) {
        answered.add(sid);

        if (answered.size === UPLOADS) {
            for (const upload of uploads) {
                await writer.write(frame(HEADERS, END_STREAM | END_HEADERS, upload, trailers));
            }

            await writer.write(frame(HEADERS, END_STREAM | END_HEADERS, last, request(0x82 /* :method GET */)));
        } else if (sid === last) {
            break;
        }
    }
}

assert.eq([ ...answered ].sort((a, b) => a - b), [ ...uploads, last ], 'every request is answered');
connection.close();
