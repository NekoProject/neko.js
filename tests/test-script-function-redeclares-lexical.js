import assert from 'neko:assert';

const directEval = new Function('source', 'eval(source);');

for (const run of [ eval, directEval ]) {
    for (const lexical of [ 'let x;', 'const x = 1;', 'class x {}' ]) {
        for (const fn of [ 'function x() {}', 'async function x() {}', 'function* x() {}' ]) {
            for (const source of [ `${lexical} ${fn}`, `${fn} ${lexical}` ]) {
                assert.throws(() => run(source), SyntaxError, source);
            }
        }
    }

    run('{ let x; } function x() {}');
    run('var x; function x() {}');
    run('function x() {} function x() {}');
}
