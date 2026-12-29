// A socket sends the memory of a module without a copy. The memory stays where it is when it
// grows, and exists until everything is sent, also if nothing else has it any more (NJS-312).

import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

// More than the buffers of a socket hold, see helpers/gc-pending-write.js.
const PAGES = neko.env.TJS_GC_STRESS ? 128 : 256;
const SIZE = PAGES * 65536;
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
    'JS grows it': send => {
        const memory = createMemory(PAGES, 0x41);

        send(memory);
        assert.eq(memory.grow(2000), PAGES);
    },
    'the module grows it': send => {
        const memory = createMemory(PAGES, 0x41);
        const { run } = new WebAssembly.Instance(sender, { env: { memory, send: () => send(memory) } }).exports;

        assert.eq(run(), PAGES);
    },
    // This detaches the ArrayBuffer, too.
    'it grows by 0 pages': send => {
        const memory = createMemory(PAGES, 0x41);

        send(memory);
        assert.eq(memory.grow(0), PAGES);
    },
};

async function run(kind, name) {
    const message = `${kind}, ${name}`;
    const server = kinds[kind].listen(Object.keys(cases).indexOf(name));
    const address = await server.opened;
    const accepted = address.readable.getReader();
    const client = kinds[kind].connect(address);
    const writer = (await client.opened).writable.getWriter();
    const { value: peer } = await accepted.read();
    const { readable } = await peer.opened;
    let writing;
    let isWritten = false;

    // Until then a chunk waits in the stream, and the socket doesn't have it.
    await writer.ready;
    cases[name](memory => {
        writing = writer.write(new Uint8Array(memory.buffer)).then(() => {
            isWritten = true;
        });
    });
    neko.engine.gc.run();

    const others = createOthers(PAGES);

    await new Promise(resolve => setTimeout(resolve, 50));

    // Windows takes everything at once, so there is nothing to see there.
    assert.ok(isWindows || !isWritten, `${message}: the socket still needs the memory`);

    let received = 0;

    const reading = (async () => {
        for await (const chunk of readable) {
            received += chunk.length;
            assert.eq(chunk.indexOf(0x99), -1, `${message}: sent another memory`);
            assert.eq(chunk.indexOf(0), -1, `${message}: sent a new memory`);
        }
    })();

    await writing;
    await writer.close();
    await reading;
    assert.eq(received, SIZE, `${message}: all of it is sent`);
    assert.eq(others.length, 4);

    client.close();
    server.close();
}

for (const name of Object.keys(cases)) {
    await Promise.all(Object.keys(kinds).map(kind => run(kind, name)));
}
