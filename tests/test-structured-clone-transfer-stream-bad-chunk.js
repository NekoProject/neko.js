import assert from 'neko:assert';

import { errorOf } from './helpers/transfer-streams.js';

// A chunk that can't be written to a message, or can't be read from it, ends both sides with a
// DataCloneError.

async function readChunk(chunk) {
    const { promise: cancelled, resolve } = Promise.withResolvers();
    const source = new ReadableStream({
        start(controller) {
            controller.enqueue('first');
            controller.enqueue(chunk);
            controller.enqueue('last');
        },
        cancel: resolve
    });
    const reader = structuredClone(source, { transfer: [ source ] }).getReader();

    assert.eq((await reader.read()).value, 'first');
    assert.eq((await errorOf(reader.read())).name, 'DataCloneError');
    assert.eq((await errorOf(reader.closed)).name, 'DataCloneError');
    assert.eq((await cancelled).name, 'DataCloneError', 'the source is told');
}

async function writeChunk(chunk) {
    const { promise: aborted, resolve } = Promise.withResolvers();
    const written = [];
    const sink = new WritableStream({
        write(value) {
            written.push(value);
        },
        abort: resolve
    });
    const writer = structuredClone(sink, { transfer: [ sink ] }).getWriter();

    await writer.write('first');
    writer.write(chunk).catch(() => {});
    assert.eq((await errorOf(writer.closed)).name, 'DataCloneError');
    assert.eq((await aborted).name, 'DataCloneError', 'the sink is told');
    assert.deepEqual(written, [ 'first' ]);
}

const { port1, port2 } = new MessageChannel();

for (const chunk of [ () => {}, port1, new ReadableStream() ]) {
    await readChunk(chunk);
    await writeChunk(chunk);
}

// Reading an array takes more stack than writing it, so some depth can only be written.
function nest(depth) {
    let value = 0;

    for (let i = 0; i < depth; i++) {
        value = [ value ];
    }

    return value;
}

function send(depth) {
    return new Promise(resolve => {
        port2.onmessage = () => resolve('message');
        port2.onmessageerror = () => resolve('messageerror');

        try {
            port1.postMessage({ type: 'chunk', value: nest(depth) });
        } catch {
            resolve('throws');
        }
    });
}

let readableDepth = 1;
let depth = 2;

while (await send(depth) === 'message') {
    readableDepth = depth;
    depth *= 2;
}

while (depth - readableDepth > 1) {
    const middle = (readableDepth + depth) >> 1;

    if (await send(middle) === 'message') {
        readableDepth = middle;
    } else {
        depth = middle;
    }
}

// Both sides use a bit more of the stack here than above.
if (await send(depth + 20) === 'messageerror') {
    await readChunk(nest(depth + 20));
    await writeChunk(nest(depth + 20));
}

port1.close();
port2.close();
