// A client that makes one HTTP/3 request, and can do what fetch() can't: present
// a certificate, or send a request as it is told to. It is as small as RFC 9000,
// 9001 and 8446 let it be: it does not verify the server, and never sends a
// packet again. So none may get lost or come out of order.

import { deadline } from './deadline.js';
import {
    HANDSHAKE, INITIAL, INITIAL_SALT, bytes, certificateVerify, cryptoFrame, expand, extension, fromPem, hmac,
    longHeader, nextSecret, none, open, packetKeys, parseFrames, readVarint, seal, sha256, uint, varint, vec, zeros,
} from './quic-crypto.js';
import { Credit } from './quic-credit.js';

const APPLICATION = 4; // not a packet type: these have a short header
const P256 = { name: 'ECDH', namedCurve: 'P-256' };

const { subtle } = crypto;

const sized = data => bytes(varint(data.length), data);

// A string of QPACK, its length in the lower bits of its first byte, whose other bits are given, and
// in as many more as that takes (RFC 9204 §4.1).
function string(s, bits = 7, first = 0) {
    const data = new TextEncoder().encode(s);
    const max = (1 << bits) - 1;
    const len = [ first | Math.min(data.length, max) ];

    if (data.length >= max) {
        let rest = data.length - max;

        for (; rest > 127; rest >>= 7) {
            len.push(rest & 127 | 128);
        }

        len.push(rest);
    }

    return bytes(len, data);
}

// A field that is not in the static table of QPACK.
const literal = (name, value) => bytes(string(name, 3, 0x20), string(value));

// Ends a stream of the client, which claims to have sent `size` bytes on it.
export const resetStream = (id, size) =>
    bytes(0x04, varint(id), varint(0x10c /* H3_REQUEST_CANCELLED */), varint(size));

// Data of a stream, which goes on after it.
export const streamData = (id, offset, data) => bytes(0x0e, varint(id), varint(offset), sized(data));

// With padding: header protection needs a packet of some length (RFC 9001 §5.4.2).
const PING = bytes(0x01, 0, 0, 0);

const PACKET_DATA = 1000;

// What each packet with the request has, the first one also the control stream every client has to
// open. The fields are literals named by the static table of QPACK, but for :protocol and the
// headers, which are not in it.
export function requestPackets(port, {
    method = 'GET', path = '/', authority = `127.0.0.1:${port}`, protocol, headers = [], body = [], stream: id = 0,
} = {}) {
    const fields = bytes(0, 0,
        0x5f, 0 /* :method */, string(method),
        path === null ? none : bytes(0xd7 /* :scheme https */, 0x51 /* :path */, string(path)),
        0x50 /* :authority */, string(authority),
        protocol ? literal(':protocol', protocol) : none,
        ...headers.map(([ name, value ]) => literal(name, value)));
    const stream = bytes(1 /* HEADERS */, sized(fields),
        ...body.map(chunk => bytes(0 /* DATA */, sized(new TextEncoder().encode(chunk)))));

    const packets = [];

    for (let at = 0; at < stream.length; at += PACKET_DATA) {
        packets.push(bytes(
            at ? none : bytes(0x0a, 2, 3, 0 /* control stream */, 4, 0 /* no settings */),
            0x0e /* STREAM with an offset and a length */ | at + PACKET_DATA >= stream.length /* FIN */, varint(id),
            varint(at), sized(stream.slice(at, at + PACKET_DATA))));
    }

    return packets;
}

// The headers of a request for /, with its method as a field of the static table of QPACK.
const shortHeaders = method => bytes(1 /* HEADERS */, sized(bytes(0, 0,
    method, 0xd7 /* :scheme https */, 0xc1 /* :path / */, 0x50 /* :authority */, string('x'))));

// Packets with the frames that frames(id) returns for each of `count` streams behind the first one.
const streamPackets = (count, frames) => Array.from({ length: Math.ceil(count / 20) }, (_, i) =>
    bytes(...Array.from({ length: Math.min(20, count - 20 * i) }, (_, j) => frames(varint(4 * (20 * i + j + 1))))));

// Packets with POSTs whose headers stop halfway, on streams of their own. Then those with the rest, if
// they are to `finish`. With `fin`, the end of each stream comes too, but not what is before it.
function halfPostPackets({ count, fin = false, finish = false }) {
    const stream = shortHeaders(0xd4 /* :method POST */);
    const last = stream.length - 1;

    return [
        ...streamPackets(count, id => bytes(0x0a /* STREAM with a length */, id, sized(stream.slice(0, last - 2)),
            fin ? bytes(0x0f /* also with an offset and FIN */, id, varint(last), sized(stream.slice(last))) : none)),
        ...finish ? streamPackets(count, id => bytes(0x0e, id, varint(last - 2), sized(stream.slice(last - 2)))) : [],
    ];
}

const getPackets = count => streamPackets(count, id =>
    bytes(0x0b /* STREAM with a length and FIN */, id, sized(shortHeaders(0xd1 /* :method GET */))));

// The limits in the transport parameters of a server's EncryptedExtensions: for the data on the whole
// connection, for that on each stream, and for the number of streams.
function parseLimits(m) {
    let pos = 6;

    while ((m[pos] << 8 | m[pos + 1]) !== 57 /* quic_transport_parameters */) {
        pos += 4 + (m[pos + 2] << 8 | m[pos + 3]);
    }

    const end = pos + 4 + (m[pos + 2] << 8 | m[pos + 3]);
    const values = {};

    for (pos += 4; pos < end;) {
        const [ id, sizeAt ] = readVarint(m, pos);
        const [ size, start ] = readVarint(m, sizeAt);

        pos = start + size;

        if (id === 4 || id === 6 || id === 8) {
            [ values[id] ] = readVarint(m, start);
        }
    }

    return { data: values[4], perStream: values[6], streams: values[8] };
}

// What the frames (of a stream, or fields of a SETTINGS one) have, as [ type, data ].
function* parseH3Frames(data) {
    for (let pos = 0; pos < data.length;) {
        const [ type, lenAt ] = readVarint(data, pos);
        const [ len, start ] = readVarint(data, lenAt);

        pos = start + len;
        yield [ type, data.slice(start, pos) ];
    }
}

function parseSettings(data) {
    const settings = {};

    for (let pos = 0; pos < data.length;) {
        const [ id, valueAt ] = readVarint(data, pos);

        [ settings[id], pos ] = readVarint(data, valueAt);
    }

    return settings;
}

/**
 * Makes a request to an HTTP/3 server on `host`, GET / by default. Its headers are a list of
 * [ name, value ]. Its body is a list of strings, each a DATA frame, and goes out in one with the
 * headers. A path of null leaves out :scheme too, as a CONNECT does. If there are halfPosts, those
 * go first (see halfPostPackets), and nobody looks at their answers.
 *
 * If there are resets, { count, size }, the client first ends so many streams without having sent
 * anything on them, as one does whose uploads were given up while they waited in its queue. Each takes
 * `size` bytes of what the server lets the client send. The client keeps to the limits of the server,
 * and so waits for more where it has to. With `twice` each reset goes out again, as if it got lost.
 *
 * before(limits) returns packets of frames that go ahead of all that, whether the limits of the server,
 * { data, perStream, streams }, allow them or not. The request is on stream 0, or on another `stream`.
 *
 * With stall, { by, requests }, the client soon takes no more of the answer: by 'ack' it acknowledges
 * nothing, by 'credit' it lets the server send 1000 bytes on the whole connection. 200 ms after the
 * answer has started, when the server can't send any more, it makes so many GETs for /. It returns
 * nothing, and waits for no answers.
 *
 * Returns { head, body } of the answer, the { settings } of the server by their ID and its { limits } as
 * they are in the end, with { reset } the error code instead of an answer if the server resets the
 * stream, or 'refused' if it closes the connection with a TLS alert. The request goes out right behind
 * the client's half of the handshake, so before the client can know whether the server takes its
 * certificate.
 *
 * With credit: { stream, connection }, each [ first, more ] as in quic-credit.js, the server may only send
 * as much on the stream of the request, or on the connection, and it throws if the server sends more. What
 * is given `ahead` for the stream goes in a packet before the request. With `pause`, `more` only comes after
 * that many ms, in which the client sends nothing new but PINGs.
 *
 * head is the header block as it came: neko.serve encodes nothing in it, so the names and values that
 * are not in the static table of QPACK can be found in it.
 */
export async function requestOverH3(port, { host = '127.0.0.1', cert, key, request, stall, credit = {} } = {}) {
    const streamCredit = new Credit(credit.stream);
    const connectionCredit = new Credit(stall?.by === 'credit' ? [ 1000, 0 ] : credit.connection);
    const requestStream = request?.stream ?? 0;
    const socket = await neko.connect('udp', host, port);
    const { readable, writable } = await socket.opened;
    const writer = writable.getWriter();
    const send = data => writer.write({ data });

    const scid = crypto.getRandomValues(new Uint8Array(8));
    let dcid = crypto.getRandomValues(new Uint8Array(8));
    const initial = await hmac(INITIAL_SALT, dcid);
    const readKeys = { [INITIAL]: await packetKeys(await expand(initial, 'server in')) };

    const { publicKey, privateKey } = await subtle.generateKey(P256, true, [ 'deriveBits' ]);
    const share = new Uint8Array(await subtle.exportKey('raw', publicKey));

    let transcript = none;
    const message = (type, ...body) => {
        const m = bytes(type, vec(3, ...body));

        transcript = bytes(transcript, m);

        return m;
    };
    const secretNow = async (from, label) => expand(from, label, await sha256(transcript));

    const parameter = (id, value) => bytes(id, vec(1, varint(value)));
    const hello = message(1, 3, 3, crypto.getRandomValues(new Uint8Array(32)), 0,
        vec(2, 0x13, 0x01 /* TLS_AES_128_GCM_SHA256 */), vec(1, 0), vec(2,
            extension(10, vec(2, uint(2, 0x0017))), // P-256
            extension(13, vec(2, 0x04, 0x03)), // ecdsa_secp256r1_sha256
            extension(16, vec(2, vec(1, 'h3'))),
            extension(43, vec(1, 3, 4)),
            extension(51, vec(2, uint(2, 0x0017), vec(2, share))),
            extension(57, 0x0f, vec(1, scid), parameter(4, connectionCredit.limit),
                parameter(5, streamCredit.limit), parameter(6, 1 << 20), parameter(7, 1 << 20),
                0x08, vec(1, varint(100)), 0x09, vec(1, varint(100)))));

    let handshake, clientSecret, serverSecret, requestContext, appKeys, limits;
    let nextPacket = 0;
    let requested = false;
    let resets = 0;

    const sendFrames = async frames =>
        send(await seal(appKeys, bytes(0x41, dcid), nextPacket++, frames));

    // Sends the request, or as many of the resets that go first as the server lets it.
    async function sendRequest() {
        const { count = 0, size = 0, twice = false } = request?.resets ?? {};
        let frames = [];

        // the request has a stream, too
        while (resets < count && resets + 1 < limits.streams && (resets + 1) * size <= limits.data) {
            const reset = resetStream(4 * ++resets, size);

            frames.push(reset, twice ? reset : none);

            // few packets, as those that the server has no room for would be lost
            if (frames.length === 50) {
                await sendFrames(bytes(...frames));
                frames = [];
            }
        }

        if (frames.length) {
            await sendFrames(bytes(...frames));
        }

        if (resets < count || requested) {
            return;
        }

        requested = true;

        const halfPosts = request?.halfPosts ? halfPostPackets(request.halfPosts) : [];

        for (const packet of [ ...halfPosts, ...requestPackets(port, request) ]) {
            await sendFrames(packet);
        }
    }

    const maxStreamData = () => bytes(0x11, varint(requestStream), varint(streamCredit.limit));
    const moreCredit = () => bytes(
        connectionCredit.raise() ? bytes(0x10 /* MAX_DATA */, varint(connectionCredit.limit)) : none,
        streamCredit.raise() ? maxStreamData() : none);

    async function onMessage(m) {
        if (m[0] === 2 /* ServerHello */) {
            transcript = bytes(transcript, m);

            let at = 44; // the extensions, behind an empty session ID

            while ((m[at] << 8 | m[at + 1]) !== 51 /* key_share */) {
                at += 4 + (m[at + 2] << 8 | m[at + 3]);
            }

            const theirs = await subtle.importKey('raw', m.slice(at + 8, at + 8 + 65), P256, true, []);
            const shared = await subtle.deriveBits({ name: 'ECDH', public: theirs }, privateKey, 256);

            handshake = await nextSecret(await hmac(zeros, zeros), new Uint8Array(shared));
            clientSecret = await secretNow(handshake, 'c hs traffic');
            serverSecret = await secretNow(handshake, 's hs traffic');
            readKeys[HANDSHAKE] = await packetKeys(serverSecret);
        } else if (m[0] === 13 /* CertificateRequest */) {
            transcript = bytes(transcript, m);
            requestContext = m.slice(4, 5 + m[4]);
        } else if (m[0] === 20 /* Finished */) {
            transcript = bytes(transcript, m);

            const master = await nextSecret(handshake, zeros);

            appKeys = await packetKeys(await secretNow(master, 'c ap traffic'));
            readKeys[APPLICATION] = await packetKeys(await secretNow(master, 's ap traffic'));

            const flight = [];

            if (requestContext) {
                flight.push(message(11, requestContext, vec(3, cert ? bytes(vec(3, fromPem(cert)), vec(2)) : none)));

                if (cert) {
                    flight.push(message(15, await certificateVerify('client', key, transcript)));
                }
            }

            flight.push(message(20, await hmac(await expand(clientSecret, 'finished'), await sha256(transcript))));

            const frame = cryptoFrame(0, bytes(...flight));

            await send(await seal(await packetKeys(clientSecret), longHeader(HANDSHAKE, dcid, scid, frame), 0, frame));

            if (credit.ahead) {
                streamCredit.limit = credit.ahead;
                await sendFrames(maxStreamData());
            }

            for (const packet of request?.before?.({ ...limits }) ?? []) {
                await sendFrames(packet);
            }

            await sendRequest();
        } else if (m[0] !== 4 /* NewSessionTicket */) {
            transcript = bytes(transcript, m);

            if (m[0] === 8 /* EncryptedExtensions */) {
                limits = parseLimits(m);
            }
        }
    }

    // A datagram as [ type, packet, position of the packet number ] of each packet in it.
    function* packets(data) {
        const to = data[0] & 0x80 ? data.slice(6, 6 + data[5]) : data.slice(1, 1 + scid.length);

        // An earlier client may have had the same port. It never told the server that it is gone,
        // so packets for it still arrive.
        if (to.join() !== scid.join()) {
            return;
        }

        let pos = 0;

        while (pos < data.length && data[pos] & 0x80) {
            const start = pos;
            const type = data[pos] >> 4 & 3;

            pos += 5;
            pos += 1 + data[pos];
            dcid = data.slice(pos + 1, pos += 1 + data[pos]);

            if (type === INITIAL) {
                const [ tokenLen, token ] = readVarint(data, pos);

                pos = token + tokenLen;
            }

            const [ len, pnPos ] = readVarint(data, pos);

            pos = pnPos + len;
            yield [ type, data.slice(start, pos), pnPos - start ];
        }

        if (data[pos] & 0x40) {
            yield [ APPLICATION, data.slice(pos), 1 + scid.length ];
        }
    }

    const cryptoData = { [INITIAL]: none, [HANDSHAKE]: none, [APPLICATION]: none };
    const taken = { [INITIAL]: 0, [HANDSHAKE]: 0, [APPLICATION]: 0 };

    async function onCrypto(type, offset, data) {
        // what is there already was sent again
        if (offset > cryptoData[type].length) {
            throw new Error('the packets of the server came out of order');
        }

        cryptoData[type] = bytes(cryptoData[type], data.slice(cryptoData[type].length - offset));

        for (;;) {
            const rest = cryptoData[type].slice(taken[type]);
            const size = 4 + (rest[1] << 16 | rest[2] << 8 | rest[3]);

            if (rest.length < 4 || rest.length < size) {
                return;
            }

            taken[type] += size;
            await onMessage(rest.slice(0, size));
        }
    }

    const streams = new Map();
    let stalled;
    let ended = false;
    let reset;

    function use(id, size) {
        connectionCredit.use(size);

        if (id === requestStream) {
            streamCredit.use(size);
        }
    }

    // Keeps the data of a STREAM frame. Returns whether the stream has ended.
    function onStream(type, id, data, offset) {
        const stream = streams.get(id) ?? { data: none, size: Infinity };

        streams.set(id, stream);

        if (offset > stream.data.length) {
            throw new Error('the packets of the server came out of order');
        }

        const more = data.slice(stream.data.length - offset);

        stream.data = bytes(stream.data, more);
        use(id, more.length);

        if (type & 0x01) {
            stream.size = offset + data.length;
        }

        return stream.data.length === stream.size;
    }

    // What to return, once the settings came as well: they are on a stream of their own, which may be
    // later than the answer.
    function answer(reset) {
        const control = [ ...streams.entries() ].find(([ id, { data } ]) => id % 4 === 3 && data[0] === 0)?.[1].data;
        const [ , settings ] = control?.length > 1 ? parseH3Frames(control.slice(1)).next().value : [];

        if (!settings) {
            return;
        }

        const text = wanted => parseH3Frames(streams.get(requestStream)?.data ?? none).filter(([ type ]) => type === wanted)
            .map(([ , data ]) => new TextDecoder().decode(data)).toArray().join('');

        return {
            settings: parseSettings(settings),
            limits,
            ...reset === undefined ? { head: text(1), body: text(0) } : { reset },
        };
    }

    const padded = bytes(cryptoFrame(0, hello), new Uint8Array(1200 - hello.length));

    await send(await seal(await packetKeys(await expand(initial, 'client in')),
        longHeader(INITIAL, dcid, scid, padded), 0, padded));

    const { signal, done } = deadline(10000);

    signal.addEventListener('abort', () => socket.close());

    let paused = credit.pause !== undefined;
    const pings = paused && setInterval(() => sendFrames(PING).catch(() => {}), 250);
    const goOn = paused && setTimeout(() => {
        paused = false;
        clearInterval(pings);
        sendFrames(moreCredit());
    }, credit.pause);

    try {
        for await (const { data } of readable) {
            for (const [ type, packet, pnPos ] of packets(data)) {
                if (!readKeys[type]) {
                    throw new Error('the packets of the server came out of order');
                }

                const { pn, frames } = await open(readKeys[type], packet, pnPos);

                for (const [ frame, first, body, offset ] of parseFrames(frames)) {
                    if (frame === 0x06) {
                        await onCrypto(type, first, body);
                    } else if (frame === 0x1c && first >> 8 === 1) { // a TLS alert
                        return 'refused';
                    } else if (frame === 0x1c || frame === 0x1d) {
                        throw new Error(`the server closed the connection with error ${first}`);
                    } else if (frame === 0x04 && first === requestStream) {
                        reset = body;
                        use(requestStream, offset - (streams.get(requestStream)?.data.length ?? 0)); // its final size
                    } else if (frame === 0x14) {
                        connectionCredit.blocked();
                    } else if (frame === 0x15 && first === requestStream) {
                        streamCredit.blocked();
                    } else if (frame === 0x15 && first % 4 === 0 && !request?.halfPosts && !stall) {
                        // To a client that is an error, as it has not opened the stream (RFC 9000 §19.13).
                        throw new Error(`the server is blocked on stream ${first}, which the client has not opened`);
                    } else if (frame === 0x10 || frame === 0x12) {
                        const limit = frame === 0x10 ? 'data' : 'streams';

                        limits[limit] = Math.max(limits[limit], first);
                        await sendRequest();
                    } else if (stall && frame >= 0x08 && frame <= 0x0f && first === requestStream) {
                        stalled ??= setTimeout(async () => {
                            for (const packet of getPackets(stall.requests)) {
                                await sendFrames(packet);
                            }

                            socket.close();
                        }, 200);
                    } else if (frame >= 0x08 && frame <= 0x0f && onStream(frame, first, body, offset) && first === requestStream) {
                        ended = true;
                    }
                }

                if (type === APPLICATION && stall?.by !== 'ack') {
                    // Or the server stops after the first few packets of a long answer.
                    const ack = bytes(0x02, varint(pn), 0, 0, varint(pn) /* and all before */);

                    // a stalled client may have closed the socket meanwhile
                    await sendFrames(bytes(ack, paused ? none : moreCredit())).catch(e => {
                        if (!stalled) {
                            throw e;
                        }
                    });
                }

                const result = (ended || reset !== undefined) && answer(reset);

                if (result) {
                    return result;
                }
            }
        }

        if (stalled) {
            return;
        }

        throw new Error('no answer from the server');
    } finally {
        done();
        clearInterval(pings);
        clearTimeout(goOn);
        socket.close();
    }
}
