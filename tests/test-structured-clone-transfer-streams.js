import assert from 'neko:assert';

import { makeStreams, useStreams } from './helpers/transfer-streams.js';

// Transferred streams are connected to the original ones, which are locked.

const { streams, written } = makeStreams('original');
const { readable, writable, transform } = streams;
const copy = structuredClone({ streams, list: [ readable, transform ] }, { transfer: Object.values(streams) });

for (const [ name, StreamClass ] of Object.entries({
    readable: ReadableStream,
    writable: WritableStream,
    transform: TransformStream
})) {
    assert.ok(copy.streams[name] !== streams[name], `${name}: a new object`);
    assert.is(copy.streams[name].constructor, StreamClass, `${name}: constructor`);
    assert.ok(copy.streams[name] instanceof StreamClass, `${name}: instanceof`);
}

assert.is(copy.list[0], copy.streams.readable, 'the same stream becomes the same object');
assert.is(copy.list[1], copy.streams.transform, 'the same stream becomes the same object');

for (const [ name, stream ] of Object.entries({
    readable,
    writable,
    'transform.readable': transform.readable,
    'transform.writable': transform.writable
})) {
    assert.ok(stream.locked, `${name}: the original is locked`);
}

assert.ok(!copy.streams.readable.locked, 'the copy is not locked');
assert.ok(!copy.streams.writable.locked, 'the copy is not locked');

assert.deepEqual(await useStreams(copy.streams), {
    read: [ 'original 1', 'original 2' ],
    transformed: [ 'original got c', 'original got d' ]
});
assert.deepEqual(await written, [ 'a', 'b' ]);

// The message can also refer to the sides of a TransformStream in the list.
const pair = new TransformStream();
const sides = structuredClone([ pair, pair.readable, pair.writable ], { transfer: [ pair ] });

assert.is(sides[0].readable, sides[1]);
assert.is(sides[0].writable, sides[2]);
