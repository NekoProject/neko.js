import assert from 'neko:assert';

// A getter changes the array that is being copied. The length and the names are those from before the
// first getter, and what is gone by the time it is its turn becomes a hole.

function cloneWith(change, list) {
    Object.defineProperty(list, 0, {
        enumerable: true,
        configurable: true,
        get() {
            change(list);

            return 'read';
        }
    });

    return structuredClone(list);
}

assert.eq(cloneWith(a => delete a[1], [ 0, 1, 2 ]), [ 'read', , 2 ], 'deletes a later element');
assert.eq(cloneWith(a => delete a[2], [ 0, 1, 2 ]), [ 'read', 1, , ], 'deletes the last element');
assert.eq(cloneWith(a => {
    a.length = 1;
}, [ 0, 1, 2 ]), [ 'read', , , ], 'makes the array shorter');
assert.eq(cloneWith(a => {
    a[1] = a[7] = a.name = 'new';
}, [ 0, , 2 ]), [ 'read', , 2 ], 'adds elements and a property');
assert.eq(cloneWith(a => {
    a[1] = 'new';
}, [ 0, 1, 2 ]), [ 'read', 'new', 2 ], 'changes a later element');
assert.eq(
    cloneWith(a => delete a.gone, Object.assign([ 0, 1 ], { gone: 1, kept: 2 })),
    Object.assign([ 'read', 1 ], { kept: 2 }),
    'deletes a property that is not an element'
);

// The outer array has no holes, getters or other properties until the inner one changes it.
function cloneOuter(change) {
    const inner = [];
    const outer = [ inner, 1, { n: 2 } ];

    Object.defineProperty(inner, 0, {
        enumerable: true,
        get() {
            change(outer);

            return 'read';
        }
    });

    return structuredClone([ outer, 'after' ]);
}

assert.eq(cloneOuter(a => delete a[1]), [ [ [ 'read' ], , { n: 2 } ], 'after' ], 'outer: deletes a later element');
assert.eq(cloneOuter(a => delete a[0]), [ [ [ 'read' ], 1, { n: 2 } ], 'after' ], 'outer: deletes the current element');
assert.eq(cloneOuter(a => {
    a.length = 1;
}), [ [ [ 'read' ], , , ], 'after' ], 'outer: makes it shorter');
assert.eq(cloneOuter(a => {
    a.length = 0;
}), [ [ [ 'read' ], , , ], 'after' ], 'outer: empties it');
assert.eq(cloneOuter(a => a.push(...new Array(100).fill('new'))),
    [ [ [ 'read' ], 1, { n: 2 } ], 'after' ], 'outer: adds elements');
assert.eq(cloneOuter(a => a.splice(0, 3, 'x', 'y', 'z')),
    [ [ [ 'read' ], 'y', 'z' ], 'after' ], 'outer: replaces the elements');
