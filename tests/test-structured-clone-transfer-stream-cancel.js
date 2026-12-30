import assert from 'neko:assert';

import { errorOf } from './helpers/transfer-streams.js';

// cancel(), abort() and errors reach the other side with their reason.

function transfer(stream) {
    return structuredClone(stream, { transfer: [ stream ] });
}

{
    const { promise, resolve } = Promise.withResolvers();

    await transfer(new ReadableStream({ cancel: resolve })).cancel({ why: 'cancelled' });
    assert.deepEqual(await promise, { why: 'cancelled' });
}

{
    const { promise, resolve } = Promise.withResolvers();

    await transfer(new WritableStream({ abort: resolve })).abort(new RangeError('aborted'));

    const reason = await promise;

    assert.ok(reason instanceof RangeError);
    assert.eq(reason.message, 'aborted');
}

{
    let controller;
    const copy = transfer(new ReadableStream({
        start(c) {
            controller = c;
        }
    }));
    const reader = copy.getReader();
    const read = reader.read();

    controller.error(new RangeError('no more data'));

    for (const promise of [ read, reader.closed ]) {
        const error = await errorOf(promise);

        assert.ok(error instanceof RangeError);
        assert.eq(error.message, 'no more data');
    }
}

{
    const writer = transfer(new WritableStream({
        write() {
            throw new RangeError('disk full');
        }
    })).getWriter();

    // As in Node.js, write() is fulfilled once the chunk was sent.
    await writer.write('a');

    const error = await errorOf(writer.closed);

    assert.ok(error instanceof RangeError);
    assert.eq(error.message, 'disk full');
}

{
    const { readable, writable } = transfer(new TransformStream({
        transform() {
            throw new RangeError('bad input');
        }
    }));
    const writer = writable.getWriter();

    writer.write('a').catch(() => {});

    const errors = await Promise.all([ errorOf(readable.getReader().read()), errorOf(writer.closed) ]);

    assert.deepEqual(errors.map(({ name, message }) => [ name, message ]),
        [ [ 'RangeError', 'bad input' ], [ 'RangeError', 'bad input' ] ]);
}

// A reason that can't be cloned becomes a DataCloneError, on both sides.
{
    const { promise, resolve } = Promise.withResolvers();
    const error = await errorOf(transfer(new ReadableStream({ cancel: resolve })).cancel(() => {}));

    assert.eq(error.name, 'DataCloneError');
    assert.eq((await promise).name, 'DataCloneError');
}
