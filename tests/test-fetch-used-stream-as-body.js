import assert from 'neko:assert';

// A stream that is locked, or that was read from or cancelled, can't be the body of
// a Response or Request: a part of it would be missing.

const states = {
    locked: stream => {
        stream.getReader();
    },
    read: async stream => {
        const reader = stream.getReader();

        await reader.read();
        reader.releaseLock();
    },
    cancelled: stream => stream.cancel(),
};

for (const [ name, prepare ] of Object.entries(states)) {
    const stream = new ReadableStream({
        start(controller) {
            controller.enqueue(new Uint8Array(1));
            controller.enqueue(new Uint8Array(1));
            controller.close();
        },
    });
    const init = { method: 'POST', body: stream, duplex: 'half' };

    await prepare(stream);

    assert.throws(() => new Response(stream), TypeError, `${name}: Response`);
    assert.throws(() => new Request('http://127.0.0.1/', init), TypeError, `${name}: Request`);
}
