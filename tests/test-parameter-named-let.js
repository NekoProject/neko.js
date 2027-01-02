import assert from 'neko:assert';

// `let` is an ordinary name for a parameter in code that isn't in strict mode.
for (const [ parameters, args ] of [
    [ 'let', '5' ],
    [ 'let, a = 1', '5' ],
    [ '{ let }', '{ let: 5 }' ],
    [ '{ let } = {}', '{ let: 5 }' ],
    [ '{ let = 5 }', '{}' ],
    [ '{ a: let }, b = 1', '{ a: 5 }' ],
    [ '[ let ] = []', '[ 5 ]' ],
    [ '{ ["a"]: let }', '{ a: 5 }' ],
    [ '[ let ], { ["a"]: b }', '[ 5 ], {}' ],
]) {
    for (const body of [ 'return let;', 'var let; return let;', 'return (() => let)();' ]) {
        const code = `return (function (${parameters}) { ${body} })(${args});`;

        assert.eq(new Function(code)(), 5, code);
    }

    assert.throws(() => new Function(`'use strict'; (function (${parameters}) {});`), SyntaxError, parameters);
}

for (const code of [
    'let let = 1;',
    'const let = 1;',
    'let { let } = {};',
    'for (let let of []);',
    '(a = 1) => { let let = 1; }',
    '({ ["a"]: b }) => { let { let } = {}; }',
    '(a = () => { let let = 1; }) => a',
]) {
    assert.throws(() => new Function(code), SyntaxError, code);
}
