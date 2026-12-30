import assert from 'neko:assert';

import { errorOf } from './helpers/transfer-streams.js';

// Garbage collection doesn't change what a program gets from transferred streams. Each function
// returns only a promise, so nothing else refers to the streams.

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const collect = setInterval(() => neko.engine.gc.run(), 1);

function transfer(stream) {
    return structuredClone(stream, { transfer: [ stream ] });
}

function reading() {
    let i = 0;

    return Array.fromAsync(transfer(new ReadableStream({
        async pull(controller) {
            await sleep(5);

            if (++i > 3) {
                controller.close();
            } else {
                controller.enqueue(i);
            }
        }
    })));
}

async function writing(written) {
    const writer = transfer(new WritableStream({
        async write(chunk) {
            await sleep(5);
            written.push(chunk);
        }
    })).getWriter();

    for (const chunk of [ 'a', 'b', 'c' ]) {
        await writer.write(chunk);
    }

    await writer.close();
}

function readerClosed() {
    return transfer(new ReadableStream({
        start(controller) {
            setTimeout(() => controller.close(), 30);
        }
    })).getReader().closed;
}

function writerClosed() {
    return transfer(new WritableStream({
        start(controller) {
            setTimeout(() => controller.error(new RangeError('failed')), 30);
        }
    })).getWriter().closed;
}

const written = [];
const [ read, , , error ] = await Promise.all([ reading(), writing(written), readerClosed(), errorOf(writerClosed()) ]);

assert.deepEqual(read, [ 1, 2, 3 ]);
assert.eq(error.message, 'failed');

while (written.length < 3) {
    await sleep(5);
}

assert.deepEqual(written, [ 'a', 'b', 'c' ]);

// The originals are not told that nobody uses their copies.
const called = [];
const originals = [
    new ReadableStream({
        cancel() {
            called.push('cancel');
        }
    }),
    new WritableStream({
        abort() {
            called.push('abort');
        }
    })
];
const collected = Promise.withResolvers();
const registry = new FinalizationRegistry(collected.resolve);

(() => originals.forEach(stream => registry.register(transfer(stream))))();

await collected.promise;
await sleep(20);
clearInterval(collect);

assert.deepEqual(called, []);
assert.ok(originals.every(({ locked }) => locked), 'the originals are still locked');
