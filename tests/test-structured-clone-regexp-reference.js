import assert from 'neko:assert';

// An object that occurs twice after a regular expression.

for (const object of [ { n: 1 }, [ 1 ], new Blob([ 'a' ]), new File([ 'a' ], 'a') ]) {
    const [ regexp, first, second, third ] = structuredClone([ /a/g, object, object, /b/ ]);

    assert.eq(String(regexp), '/a/g');
    assert.eq(String(third), '/b/');
    assert.is(first, second);
    assert.is(first.constructor, object.constructor);
}

const regexp = /a/;
const copy = structuredClone([ regexp, regexp ]);

assert.ok(copy[0] instanceof RegExp);
assert.is(copy[0], copy[1]);
