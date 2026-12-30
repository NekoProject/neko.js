import assert from 'neko:assert';

import { makeStreams, useStreams } from './helpers/transfer-streams.js';

// A transferred stream can be transferred again. The data takes every step on its way.

const { streams, written } = makeStreams('original');
let last = streams;

for (let i = 0; i < 4; i++) {
    const copy = structuredClone(last, { transfer: Object.values(last) });

    assert.ok(last.readable.locked && last.writable.locked, `${i}: locked`);
    last = copy;
}

assert.deepEqual(await useStreams(last), {
    read: [ 'original 1', 'original 2' ],
    transformed: [ 'original got c', 'original got d' ]
});
assert.deepEqual(await written, [ 'a', 'b' ]);

// The reason also reaches the first one.
const { promise, resolve } = Promise.withResolvers();
let source = new ReadableStream({ cancel: resolve });

for (let i = 0; i < 4; i++) {
    source = structuredClone(source, { transfer: [ source ] });
}

await source.cancel('reason');
assert.eq(await promise, 'reason');
