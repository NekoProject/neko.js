// A byte stream transfers the views it is given, so it refuses those of a Memory.
// The Memory and the stream still work afterwards (NJS-86).

import assert from 'neko:assert';

const newMemory = () => new WebAssembly.Memory({ initial: 1 });
const checkMemory = (m, buffer) => {
    assert.is(m.buffer, buffer, 'the Memory has the same buffer');
    assert.eq(buffer.byteLength, 65536, 'which is not detached');
};

// reader.read(view)
{
    const m = newMemory();
    const { buffer } = m;
    const reader = new Response('hello').body.getReader({ mode: 'byob' });

    const error = await reader.read(new Uint8Array(buffer, 16, 8)).then(() => null, e => e);

    assert.ok(error instanceof TypeError);
    checkMemory(m, buffer);

    const { value, done } = await reader.read(new Uint8Array(8));

    assert.eq(done, false);
    assert.eq(new TextDecoder().decode(value), 'hello', 'the data is still there for another view');

    // This is how to do it: read into another buffer and copy.
    new Uint8Array(buffer).set(value, 16);
    assert.eq(new TextDecoder().decode(new Uint8Array(buffer, 16, 5)), 'hello');
}

// controller.enqueue(view)
{
    const m = newMemory();
    const { buffer } = m;
    let controller;
    const stream = new ReadableStream({ type: 'bytes', start(c) {
        controller = c;
    } });

    assert.throws(() => controller.enqueue(new Uint8Array(buffer, 0, 8)), TypeError);
    checkMemory(m, buffer);
    controller.enqueue(new Uint8Array([ 7 ]));
    assert.eq((await stream.getReader().read()).value, new Uint8Array([ 7 ]), 'the stream accepts another view');
}

// byobRequest.respondWithNewView(view)
{
    const m = newMemory();
    const { buffer } = m;
    let error;
    const stream = new ReadableStream({ type: 'bytes', pull({ byobRequest }) {
        try {
            byobRequest.respondWithNewView(new Uint8Array(buffer, 0, 8));
        } catch (e) {
            error = e;
            byobRequest.view[0] = 5;
            byobRequest.respond(1);
        }
    } });
    // The size of the memory, because the new view needs a buffer of the same size.
    const { value } = await stream.getReader({ mode: 'byob' }).read(new Uint8Array(65536));

    assert.ok(error instanceof TypeError);
    checkMemory(m, buffer);
    assert.eq(value, new Uint8Array([ 5 ]), 'the request can still be answered');
}
