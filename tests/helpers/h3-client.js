// A client that makes one HTTP/3 request, and can do what fetch() can't: present
// a certificate, or send a request as it is told to. It is as small as RFC 9000,
// 9001 and 8446 let it be: it does not verify the server, and neither
// acknowledges packets nor sends any again. So the request and the answer have to
// fit in a few packets.

import { deadline } from './deadline.js';
import {
    HANDSHAKE, INITIAL, INITIAL_SALT, bytes, certificateVerify, cryptoFrame, expand, extension, fromPem, hmac,
    longHeader, nextSecret, none, open, packetKeys, readVarint, seal, sha256, uint, varint, vec, zeros,
} from './quic-crypto.js';

const APPLICATION = 4; // not a packet type: these have a short header
const P256 = { name: 'ECDH', namedCurve: 'P-256' };

const { subtle } = crypto;

const sized = data => bytes(varint(data.length), data);

// The request, after the control stream every client has to open. Its fields are literals named by
// the static table of QPACK, but for :protocol, which is not in it.
function requestFrames(authority, { method = 'GET', path = '/', protocol, body = [] } = {}) {
    const fields = bytes(0, 0,
        0x5f, 0 /* :method */, vec(1, method),
        path === null ? none : bytes(0xd7 /* :scheme https */, 0x51 /* :path */, vec(1, path)),
        0x50 /* :authority */, vec(1, authority),
        protocol ? bytes(0x27, 2, ':protocol', vec(1, protocol)) : none);
    const stream = bytes(1 /* HEADERS */, sized(fields),
        ...body.map(chunk => bytes(0 /* DATA */, sized(new TextEncoder().encode(chunk)))));

    return bytes(
        0x0a, 2, 3, 0 /* control stream */, 4, 0 /* no settings */,
        0x0b /* STREAM with a length and FIN */, 0, sized(stream));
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

// How many varints the frames without any other content have.
const VARINTS = { 0x01: 0, 0x10: 1, 0x11: 2, 0x12: 1, 0x13: 1, 0x14: 1, 0x15: 2, 0x16: 1, 0x17: 1, 0x19: 1, 0x1e: 0 };

// The frames that matter here, as [ type, first field, data ], and for a STREAM also its offset.
function* parseFrames(data) {
    let pos = 0;
    const next = () => {
        const [ n, end ] = readVarint(data, pos);

        pos = end;

        return n;
    };
    const take = size => data.slice(pos, pos += size);

    while (pos < data.length) {
        const type = data[pos++];

        if (type === 0x02 || type === 0x03) { // ACK
            next();
            next();

            for (let n = 2 * next() + 1 + (type === 0x03 ? 3 : 0); n > 0; n--) {
                next();
            }
        } else if (type === 0x06) { // CRYPTO
            yield [ type, next(), take(next()) ];
        } else if (type === 0x04 || type === 0x05) { // RESET_STREAM, STOP_SENDING
            const id = next();

            yield [ type, id, next() ];

            if (type === 0x04) {
                next();
            }
        } else if (type >= 0x08 && type <= 0x0f) { // STREAM
            const id = next();
            const offset = type & 0x04 ? next() : 0;

            yield [ type, id, take(type & 0x02 ? next() : data.length), offset ];
        } else if (type === 0x18) { // NEW_CONNECTION_ID
            next();
            next();
            take(take(1)[0] + 16);
        } else if (type === 0x1c || type === 0x1d) { // CONNECTION_CLOSE
            yield [ type, next(), none ];

            return;
        } else if (type in VARINTS) {
            for (let n = VARINTS[type]; n > 0; n--) {
                next();
            }
        } else if (type !== 0) {
            throw new Error(`unexpected frame ${type} from the server`);
        }
    }
}

/**
 * Makes a request to an HTTP/3 server on 127.0.0.1, GET / by default. Its body is a list of strings,
 * each a DATA frame, and goes out in one with the headers. A path of null leaves out :scheme too, as
 * a CONNECT does.
 *
 * Returns { body } of the answer and the { settings } of the server by their ID, with { reset } the
 * error code instead of a body if the server resets the stream, or 'refused' if it closes the
 * connection with a TLS alert. The request goes out right behind the client's half of the handshake,
 * so before the client can know whether the server takes its certificate.
 */
export async function requestOverH3(port, { cert, key, request } = {}) {
    const socket = await neko.connect('udp', '127.0.0.1', port);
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

    const credit = id => bytes(id, vec(1, varint(1 << 20)));
    const hello = message(1, 3, 3, crypto.getRandomValues(new Uint8Array(32)), 0,
        vec(2, 0x13, 0x01 /* TLS_AES_128_GCM_SHA256 */), vec(1, 0), vec(2,
            extension(10, vec(2, uint(2, 0x0017))), // P-256
            extension(13, vec(2, 0x04, 0x03)), // ecdsa_secp256r1_sha256
            extension(16, vec(2, vec(1, 'h3'))),
            extension(43, vec(1, 3, 4)),
            extension(51, vec(2, uint(2, 0x0017), vec(2, share))),
            extension(57, 0x0f, vec(1, scid), ...[ 4, 5, 6, 7 ].map(credit),
                0x08, vec(1, varint(100)), 0x09, vec(1, varint(100)))));

    let handshake, clientSecret, serverSecret, requestContext;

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
            const appKeys = await packetKeys(await secretNow(master, 'c ap traffic'));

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
            await send(await seal(appKeys, bytes(0x41, dcid), 0, requestFrames(`127.0.0.1:${port}`, request)));
        } else if (m[0] !== 4 /* NewSessionTicket */) {
            transcript = bytes(transcript, m);
        }
    }

    // A datagram as [ type, packet, position of the packet number ] of each packet in it.
    function* packets(data) {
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
    let ended = false;
    let reset;

    // Keeps the data of a STREAM frame. Returns whether the stream has ended.
    function onStream(type, id, data, offset) {
        const stream = streams.get(id) ?? { data: none, size: Infinity };

        streams.set(id, stream);

        if (offset > stream.data.length) {
            throw new Error('the packets of the server came out of order');
        }

        stream.data = bytes(stream.data, data.slice(stream.data.length - offset));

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

        const body = parseH3Frames(streams.get(0)?.data ?? none).filter(([ type ]) => type === 0)
            .map(([ , data ]) => new TextDecoder().decode(data)).toArray().join('');

        return { settings: parseSettings(settings), ...reset === undefined ? { body } : { reset } };
    }

    const padded = bytes(cryptoFrame(0, hello), new Uint8Array(1200 - hello.length));

    await send(await seal(await packetKeys(await expand(initial, 'client in')),
        longHeader(INITIAL, dcid, scid, padded), 0, padded));

    const { signal, done } = deadline(10000);

    signal.addEventListener('abort', () => socket.close());

    try {
        for await (const { data } of readable) {
            for (const [ type, packet, pnPos ] of packets(data)) {
                if (!readKeys[type]) {
                    throw new Error('the packets of the server came out of order');
                }

                const { frames } = await open(readKeys[type], packet, pnPos);

                for (const [ frame, first, body, offset ] of parseFrames(frames)) {
                    if (frame === 0x06) {
                        await onCrypto(type, first, body);
                    } else if (frame === 0x1c && first >> 8 === 1) { // a TLS alert
                        return 'refused';
                    } else if (frame === 0x1c || frame === 0x1d) {
                        throw new Error(`the server closed the connection with error ${first}`);
                    } else if (frame === 0x04) {
                        reset = body;
                    } else if (frame >= 0x08 && onStream(frame, first, body, offset) && first === 0) {
                        ended = true;
                    }
                }

                const result = (ended || reset !== undefined) && answer(reset);

                if (result) {
                    return result;
                }
            }
        }

        throw new Error('no answer from the server');
    } finally {
        done();
        socket.close();
    }
}
