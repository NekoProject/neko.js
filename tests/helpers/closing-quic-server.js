// The server's side of one QUIC connection that gets as far as its Finished
// (RFC 9001, RFC 8446). With the first 1-RTT packet of the client, which then
// has its side of the handshake done and a request on the way, it closes the
// connection with INTERNAL_ERROR, in a packet of the given level:
//   'handshake'  its own side is not done, so it processed nothing
//   '1-rtt'      as a server does whose handshake is done
//   'never'      it says nothing more at all, and so acknowledges nothing
//
// Or level is a function that answers the requests: it is called with the
// stream of each one once all of it is there, with write(...streams), which
// sends the client a packet with the data of some streams, each of them
// [ id, data, fin ] and all of what goes on that stream, and with the bytes of
// the request. A stream can also be a Uint8Array, a frame that is sent as it is.
// It acknowledges what the client sends, unless write.acknowledges is false, and
// lets it open as many streams as it likes, not only 100. If the function has a
// property `started`, that is called with the stream and write() as soon as the
// first data of a request is there, and can answer before the request has ended.
//
// The client gets credit to send 16 MiB, so that with 'never' it is QUIC's
// congestion window that holds an upload back.
//
// With credit: { stream, connection }, each [ first, more ] as in quic-credit.js, it
// gets only as much on the stream of a request, or on the connection, and the test
// fails if the client sends more.
//
// send(data) sends a datagram to the client; write({ data }) takes one from it.

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };

import {
    HANDSHAKE, INITIAL, INITIAL_SALT, bytes, certificateVerify, cryptoFrame, expand, extension, fromPem, hmac,
    longHeader, nextSecret, none, open, packetKeys, parseFrames, readVarint, seal, sha256, uint, varint, vec, zeros,
} from './quic-crypto.js';
import { Credit } from './quic-credit.js';

const GROUPS = { 0x0017: { name: 'ECDH', namedCurve: 'P-256' }, 0x001d: { name: 'X25519' } };
const CONNECTION_CLOSE = new Uint8Array([ 0x1c, 1 /* INTERNAL_ERROR */, 0, 0 ]);

const { subtle } = crypto;

// The connection IDs and the CRYPTO data in the client's Initial packet.
async function openInitial(packet) {
    let pos = 5;
    const dcid = packet.slice(pos + 1, pos += 1 + packet[pos]);
    const scid = packet.slice(pos + 1, pos += 1 + packet[pos]);
    const [ tokenLen, token ] = readVarint(packet, pos);
    const [ len, pnPos ] = readVarint(packet, token + tokenLen);
    const secret = await hmac(INITIAL_SALT, dcid);
    const keys = await packetKeys(await expand(secret, 'client in'));
    const { pn, frames } = await open(keys, packet.slice(0, pnPos + len), pnPos);
    const pieces = [];

    for (let at = 0; at < frames.length;) {
        const type = frames[at++];

        if (type === 0x06) {
            const [ offset, lenPos ] = readVarint(frames, at);
            const [ size, start ] = readVarint(frames, lenPos);

            pieces.push([ offset, frames.slice(start, at = start + size) ]);
        } else if (type > 0x01) {
            throw new Error(`unexpected frame ${type} in the client's Initial`);
        }
    }

    return { dcid, scid, pn, secret, pieces };
}

// The 1-RTT packet in a datagram, which can follow others, or undefined.
function find1Rtt(data) {
    let pos = 0;

    while (pos < data.length && data[pos] & 0x80) {
        const type = data[pos] >> 4 & 3;

        pos += 5;
        pos += 1 + data[pos];
        pos += 1 + data[pos];

        if (type === INITIAL) {
            const [ tokenLen, token ] = readVarint(data, pos);

            pos = token + tokenLen;
        }

        const [ len, start ] = readVarint(data, pos);

        pos = start + len;
    }

    // what is left of a padded datagram is zeros
    return data[pos] & 0x40 ? data.slice(pos) : undefined;
}

function parseClientHello(hello) {
    const at16 = pos => hello[pos] << 8 | hello[pos + 1];
    let pos = 4 + 2 + 32;
    const sessionId = hello.slice(pos + 1, pos += 1 + hello[pos]);

    pos += 2 + at16(pos); // cipher suites
    pos += 1 + hello[pos]; // compression methods
    pos += 2;

    while (at16(pos) !== 51 /* key_share */) {
        pos += 4 + at16(pos + 2);
    }

    const group = at16(pos + 6);

    return { sessionId, group, share: hello.slice(pos + 10, pos + 10 + at16(pos + 8)) };
}

// Adds a packet number to ranges, [ first, last ] each, the highest first.
function addToRanges(ranges, pn) {
    const at = ranges.findIndex(([ first ]) => first <= pn + 1);
    const near = ranges[at];

    if (near && pn >= near[0] && pn <= near[1]) {
        return;
    }

    if (near?.[1] === pn - 1) {
        near[1] = pn;
    } else if (near?.[0] === pn + 1) {
        near[0] = pn;
    } else {
        ranges.splice(at < 0 ? ranges.length : at, 0, [ pn, pn ]);
    }

    for (let i = ranges.length - 1; i > 0; i--) {
        if (ranges[i][1] + 1 === ranges[i - 1][0]) {
            ranges[i - 1][0] = ranges[i][0];
            ranges.splice(i, 1);
        }
    }
}

function ackFrame([ [ first, last ], ...others ]) {
    let above = first;

    return bytes(0x02, varint(last), 0, varint(others.length), varint(last - first), ...others.map(([ from, to ]) => {
        const range = bytes(varint(above - to - 2), varint(to - from));

        above = from;

        return range;
    }));
}

export function closingQuicServer(level, send, credit = {}) {
    const received = []; // pieces of the ClientHello
    const scid = crypto.getRandomValues(new Uint8Array(8));
    const requests = new Map(); // the pieces of each by its stream, null once it is answered
    const packets = []; // the numbers of the client's 1-RTT packets, see addToRanges()
    const connectionCredit = new Credit(credit.connection);
    const streamCredits = new Map();
    const taken = new Map(); // how much of each stream has come
    let close, clientKeys, write;

    async function answer({ dcid, scid: clientId, pn, secret, pieces }) {
        received.push(...pieces);
        received.sort(([ a ], [ b ]) => a - b);

        const hello = bytes(...received.map(([ , piece ]) => piece));

        if (hello.length < 4 || hello.length < 4 + (hello[2] << 8 | hello[3])) {
            return;
        }

        const { sessionId, group, share } = parseClientHello(hello);
        const algorithm = GROUPS[group];
        const { publicKey, privateKey } = await subtle.generateKey(algorithm, true, [ 'deriveBits' ]);
        const theirs = await subtle.importKey('raw', share, algorithm, true, []);
        const shared = await subtle.deriveBits({ name: algorithm.name, public: theirs }, privateKey, 256);
        const ours = new Uint8Array(await subtle.exportKey('raw', publicKey));

        let transcript = hello;
        const message = (type, ...body) => {
            const m = bytes(type, vec(3, ...body));

            transcript = bytes(transcript, m);

            return m;
        };

        const serverHello = message(2, 3, 3, crypto.getRandomValues(new Uint8Array(32)), vec(1, sessionId),
            0x13, 0x01 /* TLS_AES_128_GCM_SHA256 */, 0,
            vec(2, extension(43, 3, 4), extension(51, uint(2, group), vec(2, ours))));
        const handshake = await nextSecret(await hmac(zeros, zeros), new Uint8Array(shared));
        const secretNow = async (from, label) => expand(from, label, await sha256(transcript));
        const serverSecret = await secretNow(handshake, 's hs traffic');

        const parameter = (id, value) => bytes(id, vec(1, value));
        const limit = (id, value) => parameter(id, varint(value));
        const flight = [
            message(8, vec(2, extension(16, vec(2, vec(1, 'h3'))), extension(57,
                parameter(0x00, dcid), parameter(0x0f, scid),
                limit(0x04, connectionCredit.limit), limit(0x05, 1 << 24),
                limit(0x06, new Credit(credit.stream).limit), limit(0x07, 1 << 24),
                parameter(0x08, varint(typeof level === 'function' ? 1 << 24 : 100)), parameter(0x09, varint(100))))),
            message(11, vec(1), vec(3, vec(3, fromPem(cert)), vec(2))),
        ];

        flight.push(message(15, await certificateVerify('server', key, transcript)));
        flight.push(message(20, await hmac(await expand(serverSecret, 'finished'), await sha256(transcript))));

        const initialKeys = await packetKeys(await expand(secret, 'server in'));
        const handshakeKeys = await packetKeys(serverSecret);
        const master = await nextSecret(handshake, zeros);
        const appKeys = await packetKeys(await secretNow(master, 's ap traffic'));
        const ack = [ 0x02, pn, 0, 0, pn ];
        const first = bytes(ack, cryptoFrame(0, serverHello), new Uint8Array(1000));

        send(await seal(initialKeys, longHeader(INITIAL, clientId, scid, first), 0, first));

        const data = bytes(...flight);
        let sent = 0;

        for (let offset = 0; offset < data.length; offset += 1000) {
            const frame = cryptoFrame(offset, data.slice(offset, offset + 1000));

            send(await seal(handshakeKeys, longHeader(HANDSHAKE, clientId, scid, frame), sent++, frame));
        }

        close = async () => send(level === 'handshake' ?
            await seal(handshakeKeys, longHeader(HANDSHAKE, clientId, scid, CONNECTION_CLOSE), sent, CONNECTION_CLOSE) :
            await seal(appKeys, bytes(0x41, clientId), 0, CONNECTION_CLOSE));

        let written = 0;

        clientKeys = await packetKeys(await secretNow(master, 'c ap traffic'));
        write = async (...streams) => send(await seal(appKeys, bytes(0x41, clientId), written++, bytes(
            0x1e /* HANDSHAKE_DONE */,
            write.acknowledges ? ackFrame(packets.slice(0, 8)) : none, // the rest would only be sent again
            connectionCredit.raise() ? bytes(0x10 /* MAX_DATA */, varint(connectionCredit.limit)) : none,
            ...[ ...streamCredits ].filter(([ , credit ]) => credit.raise()).map(([ id, { limit } ]) =>
                bytes(0x11 /* MAX_STREAM_DATA */, varint(id), varint(limit))),
            ...streams.map(s => {
                if (s instanceof Uint8Array) {
                    return s;
                }

                const [ id, body, fin ] = s;

                return bytes(fin ? 0x0b : 0x0a, varint(id), varint(body.length), body);
            }))));
        write.acknowledges = true;
    }

    const creditOf = id => streamCredits.getOrInsertComputed(id, () => new Credit(credit.stream));

    function take(id, end) {
        const before = taken.get(id) ?? 0;
        const more = Math.max(0, end - before);

        taken.set(id, before + more);
        connectionCredit.use(more);

        if (credit.stream && id % 4 === 0) { // else there is nothing to raise, and may be thousands of streams
            creditOf(id).use(more);
        }
    }

    async function answerRequests(packet) {
        const { pn, frames } = await open(clientKeys, packet, 1 + scid.length);
        let elicits = false; // an acknowledgment

        addToRanges(packets, pn);

        for (const [ type, id, data, offset ] of parseFrames(frames)) {
            if (type >= 0x08 && type <= 0x0f) {
                elicits = true;
                take(id, offset + data.length);
            } else if (type === 0x14) {
                elicits = true;
                connectionCredit.blocked();
            } else if (type === 0x15) {
                elicits = true;
                creditOf(id).blocked();
            }

            // the other streams are the client's control streams
            if (type < 0x08 || type > 0x0f || id % 4 !== 0 || requests.get(id) === null) {
                continue;
            }

            if (!requests.has(id)) {
                requests.set(id, []);
                await level.started?.(id, write);
            }

            const pieces = requests.get(id);
            const request = []; // joined only once it is complete, as it can come in many packets
            let length = 0;
            let complete = false;

            pieces.push([ offset, data, type & 0x01 ]);
            pieces.sort(([ a ], [ b ]) => a - b);

            for (const [ start, piece, fin ] of pieces) {
                if (start > length) {
                    break;
                }

                // sent again, a piece may be cut differently
                if (start + piece.length > length) {
                    request.push(piece.subarray(length - start));
                    length = start + piece.length;
                }

                complete ||= !!fin;
            }

            if (complete) {
                requests.set(id, null);
                await level(id, write, bytes(...request));
            }
        }

        // not for a packet that only acknowledges ours, that would never end
        if (elicits && write.acknowledges) {
            await write();
        }
    }

    async function receive(data) {
        if (close) {
            const packet = find1Rtt(data);

            if (packet && typeof level === 'function') {
                await answerRequests(packet);
            } else if (packet && level !== 'never') {
                await close();
            }
        } else if ((data[0] & 0xb0) === 0x80 /* Initial */) {
            await answer(await openInitial(data));
        }
    }

    let busy = Promise.resolve();

    return {
        // The relay ignores a failed write: one in here is left unhandled, to
        // fail the test.
        async write({ data }) {
            busy = busy.then(() => receive(data));
        },
    };
}
