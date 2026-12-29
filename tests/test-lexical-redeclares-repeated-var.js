import assert from 'neko:assert';

const encoder = new TextEncoder();
const parseModule = source => neko.engine.compile(encoder.encode(source), 'module.js');
const parseFunction = source => new Function(source);
const directEval = new Function('source', 'eval(source);');
const lexicals = [ 'let x;', 'const x = 1;', 'class x {}', 'async function x() {}', 'function* x() {}' ];
const vars = [ 'var x;', 'var [ x ] = [];', 'for (var x of []);', '{ var x; }' ];

// `eval` called through another name runs the source as a script.
for (const run of [ parseModule, parseFunction, eval, directEval ]) {
    for (const lexical of lexicals) {
        for (const x of vars) {
            for (const source of [
                `var x; { ${x} ${lexical} }`,
                `{ var x; } { ${x} ${lexical} }`,
                `{ { { var x; } } } { ${x} ${lexical} }`,
                `var x; { { ${x} } ${lexical} }`,
                `var x; switch (0) { case 0: ${x} default: ${lexical} }`,
                `var x; { ${x} { ${x} } { var y; } ${lexical} }`,
            ]) {
                assert.throws(() => run(source), SyntaxError, source);
            }

            // The blocks have no `var x` of their own.
            for (const source of [
                `var x; { ${lexical} }`,
                `var x; { ${x} } { ${lexical} }`,
                `var x; { ${x} { ${lexical} } }`,
                `{ ${lexical} } { ${x} } { ${lexical} }`,
                `var x; { (() => { ${x} }); ${lexical} }`,
            ]) {
                run(source);
            }
        }
    }

    // Not in a module, where the function conflicts with the `var`.
    if (run !== parseModule) {
        assert.throws(() => run('l: function x() {} { var x = 1; const x = 1; }'), SyntaxError);
        assert.throws(() => run('function x() {} { var x; let x; }'), SyntaxError);
    }
}

for (const run of [ parseModule, parseFunction ]) {
    assert.throws(() => run('var x; { var x; using x = null; }'), SyntaxError);
    run('var x; { var x; { using x = null; } }');
}
