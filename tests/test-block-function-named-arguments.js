import assert from 'neko:assert';

const run = (body, params = '') => new Function(`return (function (${params}) { ${body} })([ 4 ], 2);`)();

// `arguments` is the arguments object until the declaration of a function with this name in a block runs.
for (const params of [ '', 'a', 'a = 1', '...a', '{ a }', '[ a ]' ]) {
    for (const [ body, expected ] of [
        [ '{ function arguments() {} } return typeof arguments;', 'function' ],
        [ '{ function arguments() {} } return eval("typeof arguments");', 'function' ],
        [ '{ function arguments() {} } return (() => typeof arguments)();', 'function' ],
        [ 'const get = () => typeof arguments; { function arguments() {} } return get();', 'function' ],
        [ 'var arguments; { function arguments() {} } return typeof arguments;', 'function' ],
        [ 'function arguments() {} { function arguments(a, b, c) {} } return arguments.length;', 3 ],
        [ 'if (1) function arguments() {} return typeof arguments;', 'function' ],
        [ 'if (0); else function arguments() {} return typeof arguments;', 'function' ],
        [ 'switch (1) { case 1: function arguments() {} } return typeof arguments;', 'function' ],
        [ 'try { throw 1; } catch (arguments) { { function arguments() {} } } return typeof arguments;', 'function' ],
        [ '{ arguments = 5; function arguments() {} } return arguments;', 5 ],
        [ '{ function arguments() {} arguments = 5; } return typeof arguments;', 'function' ],
        [ 'const { length } = arguments; { function arguments() {} } return length;', 2 ],
        [ 'if (0) function arguments() {} return arguments.length;', 2 ],
        // These functions stay in their block.
        [ '{ let arguments; { function arguments() {} } } return arguments.length;', 2 ],
        [ '{ function* arguments() {} } return arguments.length;', 2 ],
        [ '(() => { { function arguments() {} } })(); return arguments.length;', 2 ],
    ]) {
        assert.eq(run(body, params), expected, `(${params}) ${body}`);
    }
}

// As a parameter, `arguments` is not replaced.
for (const [ params, expected ] of [
    [ 'arguments', 4 ],
    [ 'arguments = 5', 4 ],
    [ '...arguments', '4,2' ],
    [ '[ arguments ]', 4 ],
    [ '{ 0: arguments }', 4 ],
]) {
    assert.eq(run('{ function arguments() {} } return String(arguments);', params), String(expected), params);
}

// Default values are outside of the scope of the body.
assert.eq(run('{ function arguments() {} } return `${get()} ${typeof arguments}`;', 'a, b, get = () => typeof arguments'), 'object function');

// eval() uses the variable that the function in the block declares.
assert.eq(run('eval("var arguments"); const { length } = arguments; { function arguments() {} } return length;', 'a = 1'), 2);
