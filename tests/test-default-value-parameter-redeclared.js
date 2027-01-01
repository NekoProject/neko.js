import assert from 'neko:assert';

const run = expression => new Function(`return ${expression};`)();

// If the body declares a parameter again, it is another variable than the one that the default values use. It
// starts with the value of the parameter.
for (const [ parameter, argument ] of [ [ 'x', '1' ], [ 'x = 1', '' ], [ '{ x }', '{ x: 1 }' ], [ '[ x ]', '[ 1 ]' ] ]) {
    for (const [ rest, body, expected ] of [
        [ 'get = () => x', 'var x; return `${x} ${get()}`;', '1 1' ],
        [ 'get = () => x', 'var x = 7; return `${x} ${get()}`;', '7 1' ],
        [ 'get = () => x', 'x = 7; if (0) { var x; } return `${x} ${get()}`;', '7 1' ],
        [ 'get = () => x', 'for (var x of [ 7 ]); return `${x} ${get()}`;', '7 1' ],
        [ 'get = () => x', 'function x() {} return `${typeof x} ${get()}`;', 'function 1' ],
        [ 'set = () => (x = 7)', 'var x; return `${set()} ${x}`;', '7 1' ],
        [ 'y = (x = 5)', 'var x; return x;', 5 ],
        [ 'y = x++', 'var x; return x;', 2 ],
        // A function in a block doesn't replace a parameter.
        [ 'get = () => x', '{ function x() {} } x = 7; return `${x} ${get()}`;', '7 7' ],
    ]) {
        const expression = `(function (${parameter}, ${rest}) { ${body} })(${argument ? argument : 'undefined'})`;

        assert.eq(run(expression), expected, expression);
    }
}

// The variables of a generator get their values when it is called, not when it starts.
let set;
const generator = (function* (x, y = (set = () => { x = 7; })) {
    var x;
    yield x;
})(1);

set();
assert.eq(generator.next().value, 1);

const other = new Function('keep', 'return (function* (y = keep(() => { arguments = 7; })) { var arguments; yield arguments; })();')(f => {
    set = f;
});

set();
assert.eq(typeof other.next().value, 'object');
