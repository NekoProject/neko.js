import assert from 'neko:assert';

// Taking a reader does not use a body, but nobody else can read or clone it until
// the reader lets go of it.

for (const object of [
    new Response('old'),
    new Request('http://127.0.0.1/', { method: 'POST', body: 'old' }),
]) {
    const name = object.constructor.name;
    const reader = object.body.getReader();
    const error = await object.text().catch(e => e);

    assert.ok(error instanceof TypeError, `${name}: text() gives ${error}`);
    assert.throws(() => object.clone(), TypeError, `${name}: clone()`);
    assert.eq(object.bodyUsed, false, `${name}: not used`);

    reader.releaseLock();
    assert.eq(await object.clone().text(), 'old', `${name}: the clone`);
    assert.eq(await object.text(), 'old', `${name}: text() after the reader let go`);
}
