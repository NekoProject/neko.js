// Shared body of the test-wasm-memory-pending-write-*.js tests: a socket sends the memory of a
// module without a copy. The memory stays where it is when it grows, and exists until everything
// is sent, also if nothing else has it any more (NJS-312).

import assert from 'neko:assert';
import path from 'neko:path';

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };

// More than the buffers of a socket hold, and less with GC stress, where each read is slow: see
// gc-pending-write.js.
const PAGES = neko.env.TJS_GC_STRESS ? { tcp: 128, pipe: 16, tls: 64 } : { tcp: 256, pipe: 256, tls: 256 };
const isWindows = navigator.userAgentData.platform === 'Windows';

// (module (import "env" "send" (func $send))
//         (import "env" "memory" (memory 1))
//         (func (export "run") (result i32) (call $send) (memory.grow (i32.const 2000))))
const sender = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 0, 1, 127,
    2, 26, 2, 3, 101, 110, 118, 4, 115, 101, 110, 100, 0, 0,
    3, 101, 110, 118, 6, 109, 101, 109, 111, 114, 121, 2, 0, 1,
    3, 2, 1, 1,
    7, 7, 1, 3, 114, 117, 110, 0, 1,
    10, 11, 1, 9, 0, 16, 0, 65, 208, 15, 64, 0, 11,
]));

const pipePath = id => {
    const name = `neko-wasm-memory-${neko.pid}-${id}`;

    return isWindows ? `\\\\?\\pipe\\${name}` : path.join(neko.tmpDir, `${name}.sock`);
};

const kinds = {
    tcp: {
        listen: () => new TCPServerSocket('127.0.0.1'),
        connect: ({ localPort }) => new TCPSocket('127.0.0.1', localPort),
    },
    pipe: {
        listen: id => new PipeServerSocket(pipePath(id)),
        connect: ({ localAddress }) => new PipeSocket(localAddress),
    },
    tls: {
        listen: () => new TLSServerSocket('127.0.0.1', { cert, key }),
        connect: ({ localPort }) => new TLSSocket('127.0.0.1', localPort, { verifyPeer: false }),
    },
};

function createMemory(pages, byte) {
    const memory = new WebAssembly.Memory({ initial: pages });

    new Uint8Array(memory.buffer).fill(byte);

    return memory;
}

// They get the addresses of a memory that was freed.
const createOthers = pages => Array.from({ length: 4 }, () => createMemory(pages, 0x99));

// Each one sends a memory. Afterwards only the socket has it.
const cases = {
    'JS grows it': (send, pages) => {
        const memory = createMemory(pages, 0x41);

        send(memory);
        assert.eq(memory.grow(2000), pages);
    },
    'the module grows it': (send, pages) => {
        const memory = createMemory(pages, 0x41);
        const { run } = new WebAssembly.Instance(sender, { env: { memory, send: () => send(memory) } }).exports;

        assert.eq(run(), pages);
    },
    // This detaches the ArrayBuffer, too.
    'it grows by 0 pages': (send, pages) => {
        const memory = createMemory(pages, 0x41);

        send(memory);
        assert.eq(memory.grow(0), pages);
    },
};

async function run(kind, name) {
    const message = `${kind}, ${name}`;
    const pages = PAGES[kind];
    const server = kinds[kind].listen(Object.keys(cases).indexOf(name));
    const address = await server.opened;
    const accepted = address.readable.getReader();
    const client = kinds[kind].connect(address);
    const writer = (await client.opened).writable.getWriter();
    const { value: peer } = await accepted.read();
    const reader = (await peer.opened).readable.getReader();
    let writing;
    let isWritten = false;

    // Until then a chunk waits in the stream, and the socket doesn't have it.
    await writer.ready;
    cases[name](memory => {
        writing = writer.write(new Uint8Array(memory.buffer)).then(() => {
            isWritten = true;
        });
    }, pages);
    neko.engine.gc.run();

    const others = createOthers(pages);

    await new Promise(resolve => setTimeout(resolve, 50));

    // Windows takes everything at once, so there is nothing to see there.
    assert.ok(isWindows || !isWritten, `${message}: the socket still needs the memory`);

    let received = 0;
    let fromOthers = false;
    let fromNew = false;

    const reading = (async () => {
        for (;;) {
            const { value: chunk, done } = await reader.read();

            if (done) {
                return;
            }

            received += chunk.length;
            // No assertion for each chunk: it would take most of the time with GC stress.
            fromOthers ||= chunk.includes(0x99);
            fromNew ||= chunk.includes(0);
        }
    })();

    await writing;
    await writer.close();
    await reading;
    assert.ok(!fromOthers, `${message}: sent another memory`);
    assert.ok(!fromNew, `${message}: sent a new memory`);
    assert.eq(received, pages * 65536, `${message}: all of it is sent`);
    assert.eq(others.length, 4);

    client.close();
    server.close();
}

export async function testPendingWrite(kind) {
    for (const name of Object.keys(cases)) {
        await run(kind, name);
    }
}
