// The server's side of one QUIC connection that gets as far as its Finished
// (RFC 9001, RFC 8446). With the first 1-RTT packet of the client, which then
// has its side of the handshake done and a request on the way, it closes the
// connection with INTERNAL_ERROR, in a packet of the given level:
//   'handshake'  its own side is not done, so it processed nothing
//   '1-rtt'      as a server does whose handshake is done
//
// send(data) sends a datagram to the client; write({ data }) takes one from it.

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };

const VERSION = [ 0, 0, 0, 1 ];
const INITIAL = 0;
const HANDSHAKE = 2;
const INITIAL_SALT = Uint8Array.fromHex('38762cf7f55934b34d179ae6a4c80cadccbb7f0a');
const GROUPS = { 0x0017: { name: 'ECDH', namedCurve: 'P-256' }, 0x001d: { name: 'X25519' } };
const CONNECTION_CLOSE = new Uint8Array([ 0x1c, 1 /* INTERNAL_ERROR */, 0, 0 ]);

const { subtle } = crypto;
const none = new Uint8Array(0);
const zeros = new Uint8Array(32);

const bytes = (...parts) => new Uint8Array(parts.flatMap(p => {
    if (typeof p === 'number') {
        return p;
    }

    return [ ...typeof p === 'string' ? new TextEncoder().encode(p) : p ];
}));
const uint = (size, n) => Array.from({ length: size }, (_, i) => (n >> 8 * (size - 1 - i)) & 0xff);
const vec = (size, ...parts) => {
    const body = bytes(...parts);

    return bytes(uint(size, body.length), body);
};
const varint = n => bytes(uint(4, (0x80000000 | n) >>> 0));
const fromPem = pem => Uint8Array.fromBase64(pem.split('-----')[2].replaceAll('\n', ''));

const sha256 = async data => new Uint8Array(await subtle.digest('SHA-256', data));

async function hmac(secret, data) {
    const k = await subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [ 'sign' ]);

    return new Uint8Array(await subtle.sign('HMAC', k, data));
}

// HKDF-Expand-Label, for no more than the one block of output everything here needs
const expand = async (secret, label, context = none, size = 32) =>
    (await hmac(secret, bytes(uint(2, size), vec(1, 'tls13 ', label), vec(1, context), 1))).slice(0, size);

async function packetKeys(secret) {
    const aes = async (label, name) =>
        subtle.importKey('raw', await expand(secret, label, none, 16), name, false, [ 'encrypt', 'decrypt' ]);

    return {
        key: await aes('quic key', 'AES-GCM'),
        hp: await aes('quic hp', 'AES-CBC'),
        iv: await expand(secret, 'quic iv', none, 12),
    };
}

const gcm = ({ iv }, pn, additionalData) =>
    ({ name: 'AES-GCM', iv: iv.map((b, i) => i === 11 ? b ^ pn : b), additionalData });

// One block of AES-ECB is the first of AES-CBC with a zero IV.
const headerMask = async ({ hp }, sample) =>
    new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv: new Uint8Array(16) }, hp, sample));

// header is all of it ahead of the packet number, which takes two bytes and
// stays below 256.
async function seal(keys, header, pn, payload) {
    const head = bytes(header, 0, pn);
    const body = new Uint8Array(await subtle.encrypt(gcm(keys, pn, head), keys.key, payload));
    const mask = await headerMask(keys, body.slice(2, 18));

    head[0] ^= mask[0] & (head[0] & 0x80 ? 0x0f : 0x1f);
    head[head.length - 2] ^= mask[1];
    head[head.length - 1] ^= mask[2];

    return bytes(head, body);
}

function readVarint(data, pos) {
    const size = 1 << (data[pos] >> 6);
    let n = data[pos] & 0x3f;

    for (let i = 1; i < size; i++) {
        n = n * 256 + data[pos + i];
    }

    return [ n, pos + size ];
}

// The connection IDs and the CRYPTO data in the client's Initial packet.
async function openInitial(packet) {
    let pos = 5;
    const dcid = packet.slice(pos + 1, pos += 1 + packet[pos]);
    const scid = packet.slice(pos + 1, pos += 1 + packet[pos]);
    const [ tokenLen, token ] = readVarint(packet, pos);
    const [ len, pnPos ] = readVarint(packet, token + tokenLen);
    const secret = await hmac(INITIAL_SALT, dcid);
    const keys = await packetKeys(await expand(secret, 'client in'));
    const mask = await headerMask(keys, packet.slice(pnPos + 4, pnPos + 20));

    packet[0] ^= mask[0] & 0x0f;

    const pnLen = (packet[0] & 0x03) + 1;

    for (let i = 0; i < pnLen; i++) {
        packet[pnPos + i] ^= mask[1 + i];
    }

    const pn = packet[pnPos + pnLen - 1];
    const body = packet.slice(pnPos + pnLen, pnPos + len);
    const frames = new Uint8Array(await subtle.decrypt(gcm(keys, pn, packet.slice(0, pnPos + pnLen)), keys.key, body));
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

// A 1-RTT packet can follow others in one datagram.
function has1Rtt(data) {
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
    return pos < data.length && (data[pos] & 0x40) !== 0;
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

// ECDSA signatures are r and s to WebCrypto, and a DER sequence of them to TLS.
function derSignature(raw) {
    const integer = n => {
        const start = n.findIndex(b => b);

        return bytes(0x02, vec(1, n[start] & 0x80 ? 0 : none, n.slice(start)));
    };

    return bytes(0x30, vec(1, integer(raw.slice(0, 32)), integer(raw.slice(32))));
}

export function closingQuicServer(level, send) {
    const received = []; // pieces of the ClientHello
    const scid = crypto.getRandomValues(new Uint8Array(8));
    let close;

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
        const extension = (type, ...body) => bytes(uint(2, type), vec(2, ...body));
        const next = async (from, input) => hmac(await expand(from, 'derived', await sha256(none)), input);

        const serverHello = message(2, 3, 3, crypto.getRandomValues(new Uint8Array(32)), vec(1, sessionId),
            0x13, 0x01 /* TLS_AES_128_GCM_SHA256 */, 0,
            vec(2, extension(43, 3, 4), extension(51, uint(2, group), vec(2, ours))));
        const handshake = await next(await hmac(zeros, zeros), new Uint8Array(shared));
        const secretNow = async (from, label) => expand(from, label, await sha256(transcript));
        const serverSecret = await secretNow(handshake, 's hs traffic');

        const parameter = (id, value) => bytes(id, vec(1, value));
        const credit = varint(1 << 20);
        const flight = [
            message(8, vec(2, extension(16, vec(2, vec(1, 'h3'))), extension(57,
                parameter(0x00, dcid), parameter(0x0f, scid),
                parameter(0x04, credit), parameter(0x05, credit), parameter(0x06, credit), parameter(0x07, credit),
                parameter(0x08, varint(100)), parameter(0x09, varint(100))))),
            message(11, vec(1), vec(3, vec(3, fromPem(cert)), vec(2))),
        ];
        const ecdsa = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
        const signed = bytes(' '.repeat(64), 'TLS 1.3, server CertificateVerify', 0, await sha256(transcript));
        const signingKey = await subtle.importKey('pkcs8', fromPem(key), ecdsa, false, [ 'sign' ]);
        const signature = new Uint8Array(await subtle.sign(ecdsa, signingKey, signed));

        flight.push(message(15, 0x04, 0x03, vec(2, derSignature(signature))));
        flight.push(message(20, await hmac(await expand(serverSecret, 'finished'), await sha256(transcript))));

        const initialKeys = await packetKeys(await expand(secret, 'server in'));
        const handshakeKeys = await packetKeys(serverSecret);
        const appKeys = await packetKeys(await secretNow(await next(handshake, zeros), 's ap traffic'));
        const long = (type, payload) => bytes(0xc1 | type << 4, VERSION, vec(1, clientId), vec(1, scid),
            type === INITIAL ? 0 : none, varint(2 + payload.length + 16));
        const cryptoFrame = (offset, data) => bytes(0x06, varint(offset), varint(data.length), data);

        const ack = [ 0x02, pn, 0, 0, pn ];
        const first = bytes(ack, cryptoFrame(0, serverHello), new Uint8Array(1000));

        send(await seal(initialKeys, long(INITIAL, first), 0, first));

        const data = bytes(...flight);
        let sent = 0;

        for (let offset = 0; offset < data.length; offset += 1000) {
            const frame = cryptoFrame(offset, data.slice(offset, offset + 1000));

            send(await seal(handshakeKeys, long(HANDSHAKE, frame), sent++, frame));
        }

        close = async () => send(level === 'handshake' ?
            await seal(handshakeKeys, long(HANDSHAKE, CONNECTION_CLOSE), sent, CONNECTION_CLOSE) :
            await seal(appKeys, bytes(0x41, clientId), 0, CONNECTION_CLOSE));
    }

    async function receive(data) {
        if (close) {
            if (has1Rtt(data)) {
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
