import assert from 'neko:assert';

const parameters = [
    [ 'x', 3 ],
    [ 'x = 1', 3 ],
    [ '{ x }', { x: 3 } ],
    [ '[ x ]', [ 3 ] ],
    [ '{ a: [ x ] }', { a: [ 3 ] } ],
    [ '...[ x ]', 3 ],
    [ '{ x = 1 }', { x: 3 } ],
    [ '{ x }, y = () => x', { x: 3 } ],
];

// The function stays in its block, because a parameter has its name.
for (const [ list, argument ] of parameters) {
    for (const block of [
        '{ function x() {} }',
        '{ { function x() {} } }',
        '{ l: function x() {} }',
        'if (1) function x() {}',
        'switch (0) { case 0: function x() {} }',
        'try { throw 1; } catch { function x() {} }',
    ]) {
        const read = body => new Function(list, body)(argument);

        assert.eq(read(`${block} return x;`), 3, `(${list}) ${block}`);
        assert.eq(read(`${block} var x; return x;`), 3, `(${list}) ${block} var x;`);
        assert.eq(read(`x = 4; ${block} return x;`), 4, `(${list}) x = 4; ${block}`);
    }

    assert.eq(new Function(list, '{ function x() {} return typeof x; }')(argument), 'function', list);
    assert.eq(new Function(list, '{ function z() {} } return typeof z;')(argument), 'function', list);
    assert.eq(new Function(list, 'function x() {} return typeof x;')(argument), 'function', list);
}

// Here, `x` is the name of a property and not of a parameter.
assert.eq(new Function('{ x: y }', '{ function x() {} } return typeof x;')({ x: 3 }), 'function');

// A nested function has parameters of its own.
assert.eq(new Function('{ x }', 'return (() => { { function x() {} } return typeof x; })();')({ x: 3 }), 'function');
