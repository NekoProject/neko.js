// A server can answer an HTTP/3 request before the upload has ended, and the network can deliver the
// end of that answer first. If the upload ended then, the client took the answer for complete: it
// closed the stream, and the request failed although the rest of the answer arrived.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { bytes, varint } from './helpers/quic-crypto.js';

const CONTROL = [ 3, bytes(0x00, 0x04, 0 /* no settings */) ];
const OK = bytes(1, 3, 0, 0, 0xd9 /* :status 200 */, 0, 2, 0x6f, 0x6b /* ok */);
const HEAD = bytes(1, 3, 0, 0, 0xd9, 0, 1, 0x61 /* a */);
const MIDDLE = bytes(0, 1, 0x62 /* b */);
const END = bytes(0, 1, 0x63 /* c */);
// This head has entry 0 of QPACK's dynamic table, so it can only be read once that is there (RFC 9204).
const BLOCKED = bytes(1, 4, 2 /* needs 1 entry */, 0, 0xd9, 0x80, 0, 1, 0x61, MIDDLE, END);
const ENCODER = [ 7, bytes(0x02, 0x3f, 0xe1, 0x1f /* 4096 bytes */, 0x43, 0x78, 0x2d, 0x61, 1, 0x62 /* x-a: b */) ];

// The streams of the requests. A streamed upload gets a connection of its own, which others can share then.
const UPLOAD = 0;
const MARKER = 4;

const piece = (offset, data, fin) =>
    bytes(fin ? 0x0f : 0x0e, varint(UPLOAD), varint(offset), varint(data.length), data);

// beforeEnd(write) sends what arrives before the upload ends, afterEnd(write) the rest.
async function run(name, beforeEnd, afterEnd) {
    const { signal, done } = deadline(10000);
    const uploadSeen = Promise.withResolvers();

    async function answer(id, write) {
        if (id === UPLOAD) {
            await afterEnd(write);
            write.acknowledges = true;
            await write();
        } else if (id === MARKER) {
            // The client keeps the stream for the acknowledgment after the upload has ended.
            write.acknowledges = false;
            await write(CONTROL);
            await beforeEnd(write);
            // Once this is there, so is what was sent before it, and the client ends the upload.
            await write([ id, OK, true ]);
        } else {
            await write([ id, OK, true ]);
        }
    }

    answer.started = uploadSeen.resolve;

    const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), { closeFirst: answer });
    const get = path => h3.fetch(path, { signal }).then(r => r.text());
    const body = new ReadableStream({
        start: controller => controller.enqueue(new Uint8Array(10)),
        async pull(controller) {
            await uploadSeen.promise;
            assert.eq(await get('/marker'), 'ok', `${name}: marker`);
            controller.close();
        },
    }, { highWaterMark: 0 });
    const text = await h3.fetch('/upload', { method: 'POST', body, duplex: 'half', signal })
        .then(r => r.text()).catch(e => e.message);

    assert.eq(text, 'abc', name);
    assert.eq(await get('/next'), 'ok', `${name}: next request`);
    assert.eq(h3.relay.ports.length, 1, `${name}: connections`);
    done();
    await h3.close();
}

const headAndEnd = write => write(piece(HEAD.length + MIDDLE.length, END, true), piece(0, HEAD));
const middle = write => write(piece(HEAD.length, MIDDLE));

await run('the middle is missing', headAndEnd, middle);

await run('the middle is missing, the upload acknowledged', headAndEnd, async write => {
    write.acknowledges = true;
    await write();
    await middle(write);
});

await run('the headers are missing',
    write => write(piece(HEAD.length, bytes(MIDDLE, END), true)),
    write => write(piece(0, HEAD)));

await run('what the headers need is missing',
    write => write([ UPLOAD, BLOCKED, true ]),
    write => write(ENCODER));
