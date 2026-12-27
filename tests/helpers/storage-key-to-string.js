import assert from 'neko:assert';

const storage = globalThis[neko.args.at(-1)];
const keys = [ 1, 0, -0, 1.5, NaN, 1n, true, null, undefined, [ 1, 2 ], { toString: () => 'object' } ];

for (const key of keys) {
    const string = String(key);

    storage.setItem(key, 'a');
    assert.eq(storage.getItem(key), 'a', `${string}: set and read with the key`);
    assert.eq(storage.getItem(string), 'a', `${string}: read with the string`);

    storage.setItem(string, 'b');
    assert.eq(storage.getItem(key), 'b', `${string}: set with the string`);
    assert.eq(storage.length, 1, `${string}: one item`);

    storage.removeItem(key);
    assert.eq(storage.getItem(key), null, `${string}: removed`);
}
