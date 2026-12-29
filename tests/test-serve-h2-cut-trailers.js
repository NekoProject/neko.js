// A handler can be at work on a request when only a part of its trailers has arrived. The rest of them used
// to end the connection.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { frame } from './helpers/raw-h2-server.js';
import { readH2Frames } from './helpers/read-h2-frames.js';

const DATA = 0x0, HEADERS = 0x1, SETTINGS = 0x4, GOAWAY = 0x7, CONTINUATION = 0x9;
const END_STREAM = 0x1, END_HEADERS = 0x4;

const encoder = new TextEncoder();
const text = s => [ s.length, ...encoder.encode(s) ];
const request = method => new Uint8Array([
    method, 0x87 /* :scheme https */, 0x84 /* :path / */, 1 /* :authority */, ...text('x'),
]);
const trailers = new Uint8Array([ 0, ...text('x-checksum'), ...text('abc') ]);
const oneFrame = frame(HEADERS, END_STREAM | END_HEADERS, 1, trailers);

let called;
let finish;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    async fetch(req) {
        if (req.method === 'POST') {
            called.resolve();
            await finish.promise;
        }

        return new Response(`${req.method} ${await req.text()}`);
    },
});

async function answers(before, after) {
    const connection = await neko.connect('tls', '127.0.0.1', server.port, { alpn: [ 'h2' ], verifyPeer: false });
    const { readable, writable } = await connection.opened;
    const writer = writable.getWriter();
    const bodies = { 1: '', 3: '' };
    let ended = 0;

    called = Promise.withResolvers();
    finish = Promise.withResolvers();

    // One write, so that the server reads all of it before it calls the handler.
    await writer.write(new Uint8Array([
        ...encoder.encode('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'),
        ...frame(SETTINGS, 0, 0),
        ...frame(HEADERS, END_HEADERS, 1, request(0x83 /* :method POST */)),
        ...frame(DATA, 0, 1, encoder.encode('hello')),
        ...before,
    ]));
    await called.promise;
    await writer.write(after);
    await writer.write(frame(HEADERS, END_STREAM | END_HEADERS, 3, request(0x82 /* :method GET */)));

    for await (const { type, flags, sid, payload } of readH2Frames(readable)) {
        assert.ok(type !== GOAWAY, 'the server keeps the connection');

        if (type === DATA) {
            bodies[sid] += new TextDecoder().decode(payload);
        }

        if ((type === HEADERS || type === DATA) && flags & END_STREAM) {
            finish.resolve();

            if (++ended === 2) {
                break;
            }
        }
    }

    connection.close();

    return bodies;
}

const expected = { 1: 'POST hello', 3: 'GET ' };

assert.eq(await answers(oneFrame.subarray(0, 14), oneFrame.subarray(14)), expected, 'a frame in two parts');
assert.eq(await answers(
    frame(HEADERS, END_STREAM, 1, trailers.subarray(0, 5)),
    frame(CONTINUATION, END_HEADERS, 1, trailers.subarray(5)),
), expected, 'two frames');
