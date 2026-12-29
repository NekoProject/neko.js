// An HTTP/2 connection can have as many uploads under way as the server allows streams. The ninth used
// to be refused. fetch sends a refused request again, which Node's client does not, so these are frames.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { frame } from './helpers/raw-h2-server.js';

const UPLOADS = 24; // neko.serve allows no more

const DATA = 0x0, HEADERS = 0x1, RST_STREAM = 0x3, SETTINGS = 0x4;
const END_STREAM = 0x1, ACK = 0x1, END_HEADERS = 0x4;

const encoder = new TextEncoder();
let arrived = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    async fetch(req) {
        if (++arrived === UPLOADS) {
            await send(sid => frame(DATA, END_STREAM, sid, encoder.encode(', end')));
        }

        return new Response(await req.text());
    },
});
const connection = await neko.connect('tls', '127.0.0.1', server.port, { alpn: [ 'h2' ], verifyPeer: false });
const { readable, writable } = await connection.opened;
const writer = writable.getWriter();
const sids = Array.from({ length: UPLOADS }, (_, i) => 2 * i + 1);

async function send(makeFrame) {
    for (const sid of sids) {
        await writer.write(makeFrame(sid));
    }
}

const text = s => [ s.length, ...encoder.encode(s) ];
const block = new Uint8Array([
    0x83 /* :method POST */, 0x87 /* :scheme https */, 0x84 /* :path / */, 1 /* :authority */, ...text('x'),
]);

await writer.write(encoder.encode('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'));
await writer.write(frame(SETTINGS, 0, 0));
await send(sid => frame(HEADERS, END_HEADERS, sid, block));
await send(sid => frame(DATA, 0, sid, encoder.encode(`upload ${sid}`)));

const answers = new Map(sids.map(sid => [ sid, '' ]));
let ended = 0;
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
        } else if (type === DATA) {
            answers.set(sid, answers.get(sid) + new TextDecoder().decode(buf.subarray(at + 9, at + 9 + len)));
        }

        assert.ok(type !== RST_STREAM, `upload ${sid} is not refused`);

        if ((type === HEADERS || type === DATA) && flags & END_STREAM) {
            ended++;
        }
    }

    rest = buf.slice(at);

    if (ended === UPLOADS) {
        break;
    }
}

assert.eq([ ...answers.values() ], sids.map(sid => `upload ${sid}, end`));
connection.close();
