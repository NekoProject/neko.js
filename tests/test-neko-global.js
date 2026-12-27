import assert from 'neko:assert';


assert.ok(typeof neko === 'object', 'the neko global is defined');
assert.ok(neko === tjs, 'neko and tjs are the same object');

for (const name of [ 'neko', 'tjs' ]) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);

    assert.eq(descriptor.enumerable, true, `${name} is enumerable`);
    assert.eq(descriptor.writable, false, `${name} is not writable`);
    assert.eq(descriptor.configurable, false, `${name} is not configurable`);
}
