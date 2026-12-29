import assert from 'neko:assert';

const parameters = [ 'x', 'y, x', 'x = 1', 'y = () => x, x', '...x', '{ x }', '[ x ] = []' ];

for (const parameter of parameters) {
    for (const wrap of [
        body => `(function (${parameter}) { ${body} })`,
        body => `((${parameter}) => { ${body} })`,
        body => `({ x(${parameter}) { ${body} } })`,
    ]) {
        for (const lexical of [ 'let x;', 'const x = 1;', 'class x {}', 'function x() {}' ]) {
            for (const body of [
                `{ var x; ${lexical} }`,
                `{ { var x; } ${lexical} }`,
                `var x; { var x; ${lexical} }`,
            ]) {
                assert.throws(() => eval(wrap(body)), SyntaxError, wrap(body));
            }

            for (const body of [
                `{ ${lexical} }`,
                `var x; { ${lexical} }`,
                `{ var x; } { ${lexical} }`,
            ]) {
                eval(wrap(body));
            }
        }
    }
}

// The parameter keeps its value.
assert.eq(new Function('x', '{ var x; } { let x = 2; } return x;')(1), 1);
assert.eq(new Function('x', '{ var x = 3; } { let x = 2; } return x;')(1), 3);
