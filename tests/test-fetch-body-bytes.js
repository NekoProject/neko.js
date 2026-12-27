import assert from 'neko:assert';

// bytes() on Response and Request.

async function rejection(promise) {
    try {
        await promise;
    } catch (e) {
        return e;
    }
}

const constructors = {
    Response: body => new Response(body),
    Request: body => new Request('http://localhost/', { method: 'POST', body }),
};

for (const [ name, create ] of Object.entries(constructors)) {
    const target = create('aé');
    const promise = target.bytes();

    assert.ok(target.bodyUsed, `${name}: body used at once`);

    const bytes = await promise;

    assert.ok(bytes instanceof Uint8Array, `${name}: Uint8Array`);
    assert.eq([ ...bytes ], [ 0x61, 0xc3, 0xa9 ], `${name}: content`);
    assert.eq(bytes.buffer.byteLength, 3, `${name}: the buffer holds nothing else`);
    assert.ok(await rejection(target.bytes()) instanceof TypeError, `${name}: can't be read twice`);

    const empty = await create(null).bytes();

    assert.ok(empty instanceof Uint8Array, `${name}: Uint8Array without a body`);
    assert.eq(empty.length, 0, `${name}: empty without a body`);
}

const chunks = new ReadableStream({
    start(controller) {
        controller.enqueue(new Uint8Array([ 1 ]));
        controller.enqueue(new Uint8Array([ 2, 3 ]));
        controller.close();
    },
});

assert.eq([ ...await new Response(chunks).bytes() ], [ 1, 2, 3 ], 'chunks are joined');

const failing = new ReadableStream({
    start(controller) {
        controller.error(new RangeError('failed'));
    },
});

assert.ok(await rejection(new Response(failing).bytes()) instanceof RangeError, 'stream error');
