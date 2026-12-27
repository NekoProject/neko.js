import assert from 'neko:assert';

// A body counts as used once anybody has read from its stream or cancelled it, and
// then it can't be read again, cloned or passed on. Releasing the lock does not
// change that.

const make = {
    Response: () => new Response('old'),
    Request: () => new Request('http://127.0.0.1/', { method: 'POST', body: 'old' }),
};
const uses = {
    async read(stream) {
        const reader = stream.getReader();

        await reader.read();
        reader.releaseLock();
    },
    async cancel(stream) {
        await stream.cancel();
    },
    async iterate(stream) {
        for await (const _ of stream.values({ preventCancel: true })) {
            break;
        }
    },
    async pipe(stream) {
        await stream.pipeTo(new WritableStream());
    },
};

for (const [ type, create ] of Object.entries(make)) {
    for (const [ name, use ] of Object.entries(uses)) {
        for (const method of [ 'arrayBuffer', 'blob', 'bytes', 'formData', 'json', 'text' ]) {
            const object = create();

            assert.eq(object.bodyUsed, false, `${type}, ${name}: not used yet`);
            await use(object.body);
            assert.eq(object.bodyUsed, true, `${type}, ${name}: used`);
            assert.eq(object.body.locked, false, `${type}, ${name}: not locked`);

            const error = await object[method]().catch(e => e);

            assert.ok(error instanceof TypeError, `${type}, ${name}: ${method}() gives ${error}`);
        }

        const object = create();

        await use(object.body);
        assert.throws(() => object.clone(), TypeError, `${type}, ${name}: clone()`);
    }
}
