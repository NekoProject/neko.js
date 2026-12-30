import assert from 'neko:assert';

import { assertUncloneable } from './helpers/uncloneable.js';

// A stream can only be transferred. Once it was closed or had failed, copying it made an object
// of its internal fields.

const closed = ReadableStream.from([]);

assert.deepEqual(await Array.fromAsync(closed), []);

const failed = new ReadableStream({
    start(controller) {
        controller.error(new Error('failed'));
    }
});

const closedWritable = new WritableStream();

await closedWritable.close();

const abortedWritable = new WritableStream();

await abortedWritable.abort('reason');

const closedTransform = new TransformStream();

await Promise.all([ closedTransform.writable.close(), Array.fromAsync(closedTransform.readable) ]);

const closedBytes = new ReadableStream({
    type: 'bytes',
    start(controller) {
        controller.close();
    }
});

for (const stream of [
    new ReadableStream(), closed, failed, closedBytes,
    ...ReadableStream.from([]).tee(), ...closedBytes.tee(),
    closedTransform.readable, new TransformStream().readable,
    new Blob([ 'a' ]).stream()
]) {
    assertUncloneable(stream, 'ReadableStream');
}

for (const stream of [
    new WritableStream(), closedWritable, abortedWritable,
    closedTransform.writable, new TransformStream().writable
]) {
    assertUncloneable(stream, 'WritableStream');
}

for (const stream of [ new TransformStream(), closedTransform ]) {
    assertUncloneable(stream, 'TransformStream');
}

// It doesn't matter that another stream is listed.
const listed = new ReadableStream();

assert.throws(() => structuredClone([ listed, closedWritable ], { transfer: [ listed ] }), {
    name: 'DataCloneError',
    message: 'WritableStream object must be in the transfer list'
});
assert.ok(!listed.locked, 'nothing was transferred');
