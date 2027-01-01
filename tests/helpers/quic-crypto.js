// What both ends of a QUIC connection need for the handshake: the packet
// protection of RFC 9001 and pieces of TLS 1.3 (RFC 8446), for the one cipher
// suite TLS_AES_128_GCM_SHA256; and the frames in a packet.

const VERSION = [ 0, 0, 0, 1 ];
export const INITIAL = 0;
export const HANDSHAKE = 2;
export const INITIAL_SALT = Uint8Array.fromHex('38762cf7f55934b34d179ae6a4c80cadccbb7f0a');

const { subtle } = crypto;
export const none = new Uint8Array(0);
export const zeros = new Uint8Array(32);

export const bytes = (...parts) => new Uint8Array(parts.flatMap(p => {
    if (typeof p === 'number') {
        return p;
    }

    return [ ...typeof p === 'string' ? new TextEncoder().encode(p) : p ];
}));
export const uint = (size, n) => Array.from({ length: size }, (_, i) => (n >> 8 * (size - 1 - i)) & 0xff);
export const vec = (size, ...parts) => {
    const body = bytes(...parts);

    return bytes(uint(size, body.length), body);
};
export const varint = n => bytes(uint(4, (0x80000000 | n) >>> 0));
export const fromPem = pem => Uint8Array.fromBase64(pem.split('-----')[2].replaceAll('\n', ''));

export const sha256 = async data => new Uint8Array(await subtle.digest('SHA-256', data));

export async function hmac(secret, data) {
    const k = await subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [ 'sign' ]);

    return new Uint8Array(await subtle.sign('HMAC', k, data));
}

// HKDF-Expand-Label, for no more than the one block of output everything here needs
export const expand = async (secret, label, context = none, size = 32) =>
    (await hmac(secret, bytes(uint(2, size), vec(1, 'tls13 ', label), vec(1, context), 1))).slice(0, size);

export async function packetKeys(secret) {
    const aes = async (label, name) =>
        subtle.importKey('raw', await expand(secret, label, none, 16), name, false, [ 'encrypt', 'decrypt' ]);

    return {
        key: await aes('quic key', 'AES-GCM'),
        hp: await aes('quic hp', 'AES-CBC'),
        iv: await expand(secret, 'quic iv', none, 12),
    };
}

const gcm = ({ iv }, pn, additionalData) =>
    ({ name: 'AES-GCM', iv: iv.map((b, i) => i < 8 ? b : b ^ pn >>> 8 * (11 - i)), additionalData });

// One block of AES-ECB is the first of AES-CBC with a zero IV.
const headerMask = async ({ hp }, sample) =>
    new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv: new Uint8Array(16) }, hp, sample));

// header is all of it ahead of the packet number, which takes two bytes.
export async function seal(keys, header, pn, payload) {
    const head = bytes(header, uint(2, pn));
    const body = new Uint8Array(await subtle.encrypt(gcm(keys, pn, head), keys.key, payload));
    const mask = await headerMask(keys, body.slice(2, 18));

    head[0] ^= mask[0] & (head[0] & 0x80 ? 0x0f : 0x1f);
    head[head.length - 2] ^= mask[1];
    head[head.length - 1] ^= mask[2];

    return bytes(head, body);
}

export function readVarint(data, pos) {
    const size = 1 << (data[pos] >> 6);
    let n = data[pos] & 0x3f;

    for (let i = 1; i < size; i++) {
        n = n * 256 + data[pos + i];
    }

    return [ n, pos + size ];
}

// Takes the protection off a packet, in place, and returns its packet number
// and frames. The number is one that fits the bytes it is sent in.
export async function open(keys, packet, pnPos) {
    const mask = await headerMask(keys, packet.slice(pnPos + 4, pnPos + 20));

    packet[0] ^= mask[0] & (packet[0] & 0x80 ? 0x0f : 0x1f);

    const start = pnPos + (packet[0] & 0x03) + 1;

    for (let i = pnPos; i < start; i++) {
        packet[i] ^= mask[1 + i - pnPos];
    }

    const pn = packet.slice(pnPos, start).reduce((n, b) => n * 256 + b, 0);
    const params = gcm(keys, pn, packet.slice(0, start));

    return { pn, frames: new Uint8Array(await subtle.decrypt(params, keys.key, packet.slice(start))) };
}

export const extension = (type, ...body) => bytes(uint(2, type), vec(2, ...body));
export const cryptoFrame = (offset, data) => bytes(0x06, varint(offset), varint(data.length), data);
export const longHeader = (type, dcid, scid, payload) => bytes(0xc1 | type << 4, VERSION, vec(1, dcid), vec(1, scid),
    type === INITIAL ? 0 : none, varint(2 + payload.length + 16));

// The next secret of the TLS 1.3 key schedule.
export const nextSecret = async (from, input) => hmac(await expand(from, 'derived', await sha256(none)), input);

// ECDSA signatures are r and s to WebCrypto, and a DER sequence of them to TLS.
function derSignature(raw) {
    const integer = n => {
        const start = n.findIndex(b => b);

        return bytes(0x02, vec(1, n[start] & 0x80 ? 0 : none, n.slice(start)));
    };

    return bytes(0x30, vec(1, integer(raw.slice(0, 32)), integer(raw.slice(32))));
}

// The CertificateVerify message of 'server' or 'client'; key is a P-256 one.
export async function certificateVerify(side, key, transcript) {
    const ecdsa = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
    const signed = bytes(' '.repeat(64), `TLS 1.3, ${side} CertificateVerify`, 0, await sha256(transcript));
    const signingKey = await subtle.importKey('pkcs8', fromPem(key), ecdsa, false, [ 'sign' ]);

    return bytes(0x04, 0x03, vec(2, derSignature(new Uint8Array(await subtle.sign(ecdsa, signingKey, signed)))));
}

// How many varints the frames without any other content have.
const VARINTS = { 0x01: 0, 0x11: 2, 0x13: 1, 0x16: 1, 0x17: 1, 0x19: 1, 0x1e: 0 };

// The frames that matter here, as [ type, first field, data ], and for a STREAM also its offset, for a
// RESET_STREAM its final size.
export function* parseFrames(data) {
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
            yield [ type, next(), next(), type === 0x04 ? next() : 0 ];
        } else if (type === 0x10 || type === 0x12) { // MAX_DATA, MAX_STREAMS of those with two sides
            yield [ type, next(), none ];
        } else if (type >= 0x08 && type <= 0x0f) { // STREAM
            const id = next();
            const offset = type & 0x04 ? next() : 0;

            yield [ type, id, take(type & 0x02 ? next() : data.length), offset ];
        } else if (type === 0x14 || type === 0x15) { // DATA_BLOCKED, STREAM_DATA_BLOCKED
            const first = next();

            yield [ type, first, none ];

            if (type === 0x15) {
                next();
            }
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
            throw new Error(`unexpected frame ${type}`);
        }
    }
}
