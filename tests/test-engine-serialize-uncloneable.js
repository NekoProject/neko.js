import assert from 'neko:assert';

// structuredClone() copies these, but the format for code can't hold them. It used to write
// an empty object.

const { serialize } = neko.engine;
const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 128 }, true, [ 'encrypt' ]);

for (const value of [ new Blob([ 'a' ]), new File([ 'a' ], 'a'), key ]) {
    assert.throws(() => serialize(value), TypeError, value.constructor.name);
    assert.throws(() => serialize([ { value } ]), TypeError, value.constructor.name);
}
