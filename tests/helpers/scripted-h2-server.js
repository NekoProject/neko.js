// A TLS server that speaks HTTP/2 at the level of frames, on any number of
// connections, so tests can script what neko.serve never does.
//
// onRequest(req) is called for each request once all of it is there: req has
//   n         counts the requests over all connections, from 1
//   conn      { id, send(...frames), close() }; id counts the connections from 1
//   sid       the stream
//   block     its header block, as HPACK has it, from all its frames
//   frames    how many frames that took
//   bodyLen   how many bytes of body came
//   ended     whether that was all of it
// onHeaders(req) is called when only its headers are there.
// onReset() is called when the client has reset a stream.
// onConnect(conn) is called for a new connection: the bytes it returns go in one write with the SETTINGS.
// onPing() is called for a PING of the client: the bytes it returns go in one write with the answer.
// credit: false keeps the server from ever extending the client's send window.
// maxStreams: how many streams the client may have open at once.
// answerPings: false keeps the server from ever answering a PING.
// The state it returns has resets, the streams the client reset, as { sid, error }, and
// dataAfterEnd, how many DATA frames came for requests that had ended.

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };
import { frame } from './raw-h2-server.js';

const PREFACE_LEN = 24;
const DATA = 0x0;
const HEADERS = 0x1;
const RST_STREAM = 0x3;
const SETTINGS = 0x4;
const MAX_CONCURRENT_STREAMS = 0x3;
const PING = 0x6;
const GOAWAY = 0x7;
const WINDOW_UPDATE = 0x8;
const CONTINUATION = 0x9;
const ACK = 0x1;
const END_STREAM = 0x1;
const END_HEADERS = 0x4;

export const NO_ERROR = 0x0;
export const REFUSED_STREAM = 0x7;
export const ENHANCE_YOUR_CALM = 0xb;

const enc = new TextEncoder();

function u32(...values) {
    const buf = new Uint8Array(values.length * 4);
    const view = new DataView(buf.buffer);

    values.forEach((v, i) => view.setUint32(i * 4, v));

    return buf;
}

export const goaway = (lastSid, error = NO_ERROR) => frame(GOAWAY, 0, 0, u32(lastSid, error));
export const rstStream = (sid, error) => frame(RST_STREAM, 0, sid, u32(error));
export const windowUpdate = (sid, credit) => frame(WINDOW_UPDATE, 0, sid, u32(credit));
export const data = (sid, text, end = true) => frame(DATA, end ? END_STREAM : 0, sid, enc.encode(text));

// Headers with a :status and nothing else: an HPACK literal without indexing,
// its name being entry 8 of the static table.
export const status = (sid, code, end = false) =>
    frame(HEADERS, END_HEADERS | (end ? END_STREAM : 0), sid, new Uint8Array([ 0x08, 3, ...enc.encode(String(code)) ]));

// A header block, as HPACK has it (RFC 7541 §6), without Huffman coding:
//   literal(name, value)       a new header, which goes into the dynamic table
//   indexed(i)                 entry i of the table
//   indexedName(i, value)      the name of entry i with a new value, which goes into the table too
// The indexes are below 63, or 127 for indexed(), so that they take one byte.
const string = s => new Uint8Array([ s.length, ...enc.encode(s) ]);

export const literal = (name, value) => [ 0x40, ...string(name), ...string(value) ];
export const indexed = i => [ 0x80 | i ];
export const indexedName = (i, value) => [ 0x40 | i, ...string(value) ];

// Headers with the given fields; those of an answer have a :status, trailers have code null.
export const headers = (sid, fields, end = false, code = 200) => frame(HEADERS, END_HEADERS | (end ? END_STREAM : 0), sid,
    new Uint8Array([ ...code ? [ 0x08, ...string(String(code)) ] : [], ...fields.flat() ]));

export async function createScriptedH2Server({ onConnect, onHeaders, onRequest, onReset, onPing, credit = true, maxStreams, answerPings = true }) {
    const server = await neko.listen('tls', '127.0.0.1', 0, { cert, key, alpn: [ 'h2' ] });
    const { readable, localPort } = await server.opened;
    const sockets = [];
    const state = {
        url: `https://127.0.0.1:${localPort}/`,
        requests: 0,
        connections: 0,
        resets: [],
        dataAfterEnd: 0,
        close: () => [ server, ...sockets ].forEach(s => s.close()),
    };

    async function handle(socket) {
        const streams = await socket.opened;
        const reader = streams.readable.getReader();
        const writer = streams.writable.getWriter();
        const requests = new Map();
        let unfinished; // the request whose header block goes on in the next frame
        const conn = {
            id: ++state.connections,
            send: (...frames) => Promise.all(frames.map(f => writer.write(f).catch(() => {}))),
            close: () => socket.close(),
        };
        let buf = new Uint8Array(0);
        let skip = PREFACE_LEN;

        const settings = frame(SETTINGS, 0, 0, maxStreams === undefined
            ? undefined
            : new Uint8Array([ 0, MAX_CONCURRENT_STREAMS, ...u32(maxStreams) ]));

        conn.send(new Uint8Array([ ...settings, ...onConnect?.(conn) ?? [] ]));

        while (true) {
            const { value, done } = await reader.read();

            if (done) {
                return;
            }

            const merged = new Uint8Array(buf.length + value.length);

            merged.set(buf);
            merged.set(value, buf.length);
            buf = merged;

            if (buf.length < skip) {
                continue;
            }

            buf = buf.subarray(skip);
            skip = 0;

            while (buf.length >= 9) {
                const len = (buf[0] << 16) | (buf[1] << 8) | buf[2];

                if (buf.length < 9 + len) {
                    break;
                }

                const type = buf[3];
                const flags = buf[4];
                const sid = new DataView(buf.buffer, buf.byteOffset + 5, 4).getUint32(0) & 0x7fffffff;
                const payload = buf.subarray(9, 9 + len);

                buf = buf.subarray(9 + len);

                if (type === SETTINGS && !(flags & ACK)) {
                    conn.send(frame(SETTINGS, ACK, 0));
                } else if (type === PING && !(flags & ACK)) {
                    if (answerPings) {
                        conn.send(new Uint8Array([ ...frame(PING, ACK, 0, payload), ...onPing?.() ?? [] ]));
                    }
                } else if (type === HEADERS || type === CONTINUATION) {
                    if (type === HEADERS) {
                        unfinished = { sid, conn, block: [], frames: 0, ended: !!(flags & END_STREAM), bodyLen: 0 };
                    }

                    unfinished.block.push(...payload);
                    unfinished.frames++;

                    if (!(flags & END_HEADERS)) {
                        continue;
                    }

                    const { block, ...rest } = unfinished;
                    const req = { ...rest, n: ++state.requests, block: new Uint8Array(block) };

                    requests.set(sid, req);
                    onHeaders?.(req);

                    if (req.ended) {
                        onRequest?.(req);
                    }
                } else if (type === DATA) {
                    requests.get(sid).bodyLen += len;
                    state.dataAfterEnd += requests.get(sid).ended;

                    if (credit && len) {
                        conn.send(windowUpdate(0, len), windowUpdate(sid, len));
                    }
                } else if (type === RST_STREAM) {
                    state.resets.push({ sid, error: new DataView(payload.slice().buffer).getUint32(0) });
                    onReset?.();
                }

                if (type === DATA && (flags & END_STREAM)) {
                    requests.get(sid).ended = true;
                    onRequest?.(requests.get(sid));
                }
            }
        }
    }

    (async () => {
        for await (const socket of readable) {
            sockets.push(socket);
            handle(socket).catch(() => {}).finally(() => socket.close());
        }
    })().catch(() => {});

    return state;
}
