import assert from 'neko:assert';

// The holes of an array stay holes, and an element that is undefined stays an element.

const deleted = [ 1, 2, 3 ];

delete deleted[1];

const longer = [ 1 ];

longer.length = 4;

for (const [ name, list, keys ] of [
    [ 'at the start, before undefined', [ , undefined, 7 ], [ '1', '2' ] ],
    [ 'in the middle', [ 1, , 3 ], [ '0', '2' ] ],
    [ 'at the end', [ 1, 2, , ], [ '0', '1' ] ],
    [ 'several runs', [ , , 1, , , , 2, , ], [ '2', '6' ] ],
    [ 'nothing else', new Array(3), [] ],
    [ 'after delete', deleted, [ '0', '2' ] ],
    [ 'after setting the length', longer, [ '0' ] ],
    [ 'no holes', [ undefined, null, 0 ], [ '0', '1', '2' ] ],
    [ 'empty', [], [] ],
]) {
    const copy = structuredClone(list);

    assert.eq(copy.length, list.length, `${name}: length`);
    assert.eq(Object.keys(copy), keys, `${name}: elements`);
    assert.eq(copy, list, `${name}: values`);
}

const nested = structuredClone({ list: [ , [ , 1 ] ], map: new Map([ [ 'k', [ 2, , ] ] ]), after: 'x' });

assert.eq(nested, { list: [ , [ , 1 ] ], map: new Map([ [ 'k', [ 2, , ] ] ]), after: 'x' }, 'in an object and a Map');

const twice = [ , 1 ];
const object = { n: 1 };
const copy = structuredClone([ twice, , twice, [ , object ], object, , object ]);

assert.eq(copy, [ [ , 1 ], , [ , 1 ], [ , { n: 1 } ], { n: 1 }, , { n: 1 } ], 'values that occur more than once');
assert.is(copy[2], copy[0], 'the same array is copied once');
assert.is(copy[4], copy[3][1], 'the same object is copied once, also after holes');
assert.is(copy[6], copy[4], 'the same object is copied once, also with holes in between');

const self = [ , , ];

self[1] = self;

const selfCopy = structuredClone(self);

assert.eq(Object.keys(selfCopy), [ '1' ], 'an array that contains itself');
assert.is(selfCopy[1], selfCopy, 'the copy contains itself');
