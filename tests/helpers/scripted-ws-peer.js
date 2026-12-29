// A WebSocket peer played byte for byte over TCP, so tests can close connections in ways neko's own
// ends never do, and see every frame that neko sends.
//
// peer has
//   next()               the next frame { opcode, payload } it gets, or null once the connection ended
//   rest()               all messages until the connection ends: strings, Uint8Arrays, and { code, reason }
//                        for a Close frame
//   readWhile(condition), readSlowly(seconds, bytesPerSecond)
//                        read ahead, for next() and rest() to start with
//   send(opcode, bytes)  sends a frame
//   end()                ends its own side of the connection, and still reads
//   close()              closes the connection without a Close frame

const enc = new TextEncoder();
const dec = new TextDecoder();

const CONTINUATION = 0;

export const TEXT = 1;
export const BINARY = 2;
export const CLOSE = 8;

export function closePayload(code, reason = '') {
    return new Uint8Array([ code >> 8, code & 0xff, ...enc.encode(reason) ]);
}

// What a Close frame says: { code, reason }, empty for one without a code.
export function parseClose(frame) {
    if (frame?.opcode !== CLOSE) {
        return frame;
    }

    const { payload } = frame;

    return payload.length === 0 ? {} : { code: payload[0] << 8 | payload[1], reason: dec.decode(payload.subarray(2)) };
}

async function accept(key) {
    const hash = await crypto.subtle.digest('SHA-1', enc.encode(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`));

    return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

class Peer {
    #reader;
    #writer;
    #socket;
    #masks;
    #buffer = new Uint8Array(0);

    constructor(socket, { readable, writable }, masks) {
        this.#socket = socket;
        this.#reader = readable.getReader();
        this.#writer = writable.getWriter();
        this.#masks = masks;
    }

    // Returns how many bytes it read, 0 once the connection ended.
    async #fill() {
        const { value, done } = await this.#reader.read().catch(() => ({ done: true }));

        if (done) {
            // Like any real peer. neko.js waits for this before it closes the connection.
            this.end().catch(() => {});

            return 0;
        }

        const merged = new Uint8Array(this.#buffer.length + value.length);

        merged.set(this.#buffer);
        merged.set(value, this.#buffer.length);
        this.#buffer = merged;

        return value.length;
    }

    async #take(length) {
        while (this.#buffer.length < length) {
            if (!await this.#fill()) {
                return null;
            }
        }

        const taken = this.#buffer.slice(0, length);

        this.#buffer = this.#buffer.subarray(length);

        return taken;
    }

    async head() {
        let head = '';

        while (!head.endsWith('\r\n\r\n')) {
            const byte = await this.#take(1);

            if (!byte) {
                throw new Error(`the connection ended after '${head}'`);
            }

            head += String.fromCharCode(byte[0]);
        }

        return head;
    }

    write(text) {
        return this.#writer.write(typeof text === 'string' ? enc.encode(text) : text);
    }

    async readWhile(condition) {
        while (condition() && await this.#fill() > 0) {
            // A server in this process gets to send more before we look again.
            await new Promise(resolve => setTimeout(resolve, 5));
        }
    }

    async readSlowly(seconds, bytesPerSecond) {
        const start = performance.now();
        const elapsed = () => (performance.now() - start) / 1000;

        for (let read = 0, got = 1; got > 0 && elapsed() < seconds; read += got) {
            got = await this.#fill();

            while (read + got > elapsed() * bytesPerSecond && elapsed() < seconds) {
                await new Promise(resolve => setTimeout(resolve, 50));
            }
        }
    }

    async next() {
        const start = await this.#take(2);

        if (!start) {
            return null;
        }

        let length = start[1] & 0x7f;

        if (length >= 126) {
            const bytes = await this.#take(length === 126 ? 2 : 8);

            length = bytes.reduce((n, byte) => n * 256 + byte, 0);
        }

        const mask = start[1] & 0x80 ? await this.#take(4) : null;
        const payload = await this.#take(length);

        return payload && {
            opcode: start[0] & 0x0f,
            payload: mask ? payload.map((byte, i) => byte ^ mask[i & 3]) : payload,
        };
    }

    async rest() {
        const messages = [];

        for (let frame; (frame = await this.next());) {
            if (frame.opcode === CONTINUATION) {
                messages.at(-1).parts.push(frame.payload);
            } else {
                messages.push({ frame, parts: [ frame.payload ] });
            }
        }

        return Promise.all(messages.map(async ({ frame, parts }) => {
            const blob = new Blob(parts);

            return frame.opcode === TEXT ? blob.text() : frame.opcode === BINARY ? blob.bytes() : parseClose(frame);
        }));
    }

    send(opcode, bytes = []) {
        // Masked with zeros, which leaves the payload as it is.
        const mask = this.#masks ? [ 0, 0, 0, 0 ] : [];

        return this.write(new Uint8Array([ 0x80 | opcode, bytes.length | (this.#masks ? 0x80 : 0), ...mask, ...bytes ]));
    }

    end() {
        return this.#writer.close();
    }

    close() {
        this.#socket.close();
    }
}

// Accepts every connection as a WebSocket and gives it to script(peer). tls: { cert, key } makes it a wss server.
export async function createWsPeerServer(script, tls) {
    const server = await neko.listen(tls ? 'tls' : 'tcp', '127.0.0.1', 0, tls);
    const { readable, localPort } = await server.opened;
    const sockets = [];

    async function handle(socket) {
        const peer = new Peer(socket, await socket.opened, false);
        const [ , key ] = /^sec-websocket-key: (.*)\r$/im.exec(await peer.head());

        await peer.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n' +
            `Sec-WebSocket-Accept: ${await accept(key)}\r\n\r\n`);
        await script(peer);
    }

    (async () => {
        for await (const socket of readable) {
            sockets.push(socket);
            handle(socket).catch(() => {});
        }
    })().catch(() => {});

    return {
        url: `${tls ? 'wss' : 'ws'}://127.0.0.1:${localPort}/`,
        close: () => [ server, ...sockets ].forEach(socket => socket.close()),
    };
}

// Connects to a WebSocket server on 127.0.0.1.
export async function connectWsPeer(port, { tls = false } = {}) {
    const socket = await neko.connect(tls ? 'tls' : 'tcp', '127.0.0.1', port, tls ? { verifyPeer: false } : undefined);
    const peer = new Peer(socket, await socket.opened, true);

    await peer.write('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n' +
        'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');

    const head = await peer.head();

    if (!head.startsWith('HTTP/1.1 101 ')) {
        throw new Error(head.split('\r\n')[0]);
    }

    return peer;
}
