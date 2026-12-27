import assert from 'neko:assert';

// The stream behind a cloned body is cancelled once neither copy wants it any more,
// and until then each can be read whatever happens to the other. An error gets to both.

let cancelled = 0;
let controller;

function make() {
    return new Response(new ReadableStream({
        start: c => {
            controller = c;
        },
        cancel: () => {
            cancelled++;
        },
    }));
}

{
    const original = make();
    const clone = original.clone();
    const first = original.body.cancel();

    controller.enqueue(new Uint8Array([ 1 ]));

    const reader = clone.body.getReader();

    assert.eq((await reader.read()).value, new Uint8Array([ 1 ]), 'the clone goes on');
    assert.eq(cancelled, 0, 'still wanted');

    await Promise.all([ first, reader.cancel() ]);
    assert.eq(cancelled, 1, 'cancelled once');
}

{
    const original = make();
    const clone = original.clone();
    const error = new RangeError('broken');

    controller.error(error);

    for (const response of [ original, clone ]) {
        assert.eq(await response.text().catch(e => e), error, 'the error of the stream');
    }
}

{
    const original = make();
    const clone = original.clone();
    const first = original.body.cancel();

    controller.close();
    assert.eq(await clone.text(), '', 'ends');
    await first;
    assert.eq(cancelled, 1, 'not cancelled after its end');
}
