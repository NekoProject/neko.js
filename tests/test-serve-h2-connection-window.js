// An HTTP/2 connection can be used for any number of requests. Each leaves some of the window it
// brings unused, and after about 8190 of them the sum was more than a window can have (RFC 9113
// §6.9.1), so the client ended the connection. fetch has the same code for its side.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { frame } from './helpers/raw-h2-server.js';

const REQUESTS = neko.env.TJS_GC_STRESS ? 40 : 8400;
const AT_ONCE = 20;
const MAX_WINDOW = 2 ** 31 - 1;

const DATA = 0x0, HEADERS = 0x1, SETTINGS = 0x4, WINDOW_UPDATE = 0x8;
const END_STREAM = 0x1, ACK = 0x1, END_HEADERS = 0x4;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: () => new Response(),
});
const connection = await neko.connect('tls', '127.0.0.1', server.port, { alpn: [ 'h2' ], verifyPeer: false });
const { readable, writable } = await connection.opened;
const writer = writable.getWriter();

// The server answers a CONNECT itself. With a handler for each this would take much longer.
const text = s => [ s.length, ...new TextEncoder().encode(s) ];
const block = new Uint8Array([ 2 /* :method */, ...text('CONNECT'), 1 /* :authority */, ...text('x') ]);

let sent = 0;
let answered = 0;
let window = 65535;

async function sendRequests() {
    const frames = [];

    for (let i = 0; i < AT_ONCE; i++) {
        frames.push(...frame(HEADERS, END_HEADERS | END_STREAM, 2 * sent++ + 1, block));
    }

    await writer.write(new Uint8Array(frames));
}

await writer.write(new TextEncoder().encode('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'));
await writer.write(frame(SETTINGS, 0, 0));
await sendRequests();

let rest = new Uint8Array(0);

for await (const chunk of readable) {
    const buf = new Uint8Array(rest.length + chunk.length);

    buf.set(rest);
    buf.set(chunk, rest.length);

    const view = new DataView(buf.buffer);
    let at = 0;

    for (let len; at + 9 <= buf.length && at + 9 + (len = view.getUint32(at) >>> 8) <= buf.length; at += 9 + len) {
        const [ type, flags, sid ] = [ buf[at + 3], buf[at + 4], view.getUint32(at + 5) ];

        if (type === SETTINGS && !(flags & ACK)) {
            await writer.write(frame(SETTINGS, ACK, 0));
        } else if (type === WINDOW_UPDATE && sid === 0) {
            window += view.getUint32(at + 9);
            assert.ok(window <= MAX_WINDOW, `a window of ${window} after ${answered} requests`);
        } else if ((type === HEADERS || type === DATA) && flags & END_STREAM) {
            answered++;
        }
    }

    rest = buf.slice(at);

    if (answered >= REQUESTS) {
        break;
    }

    if (answered === sent) {
        await sendRequests();
    }
}

assert.eq(answered, REQUESTS);
connection.close();
