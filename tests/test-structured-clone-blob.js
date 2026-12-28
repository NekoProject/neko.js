import assert from 'neko:assert';

const isCopy = async (copy, original, text) => {
    assert.ok(copy instanceof Blob, `${text}: is a Blob`);
    assert.isNot(copy, original);
    assert.eq(copy.size, original.size, `${text}: size`);
    assert.eq(copy.type, original.type, `${text}: type`);
    assert.eq(await copy.text(), text);
};

const blob = new Blob([ 'abc' ], { type: 'text/plain' });

await isCopy(structuredClone(blob), blob, 'abc');
await isCopy(structuredClone(structuredClone(blob)), blob, 'abc');

const empty = new Blob();

await isCopy(structuredClone(empty), empty, '');

const nested = new Blob([ 'ab', new Blob([ 'c', new Blob([ 'é' ]) ]), new Uint8Array([ 100 ]) ]);

await isCopy(structuredClone(nested), nested, 'abcéd');

// The copy still has the methods of a Blob.
assert.eq(await structuredClone(blob).slice(1).text(), 'bc');
assert.eq(await new Blob([ structuredClone(blob), 'd' ]).text(), 'abcd');

const copy = structuredClone({ a: [ blob ], map: new Map([ [ 'key', blob ] ]), set: new Set([ blob ]) });

await isCopy(copy.a[0], blob, 'abc');
await isCopy(copy.map.get('key'), blob, 'abc');
await isCopy([ ...copy.set ][0], blob, 'abc');
