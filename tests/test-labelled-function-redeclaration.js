import assert from 'neko:assert';

const encoder = new TextEncoder();
const parseModule = source => neko.engine.compile(encoder.encode(source), 'module.js');
const functionBody = source => new Function(source)();
const directEval = new Function('source', 'eval(source);');

// `eval` called through another name runs the source as a script.
for (const run of [ eval, directEval, functionBody ]) {
    for (const declaration of [
        'var x;',
        'for (var x of []);',
        '{ var x; }',
        'function x() {}',
        'async function x() {}',
        'function* x() {}',
        'l: function x() {}',
        '{ let x; }',
    ]) {
        run(`${declaration} l: function x() {}`);
        run(`l: function x() {} ${declaration}`);
        run(`${declaration} k: l: function x() {}`);
    }

    for (const lexical of [ 'let x;', 'const x = 1;', 'class x {}' ]) {
        assert.throws(() => run(`${lexical} l: function x() {}`), SyntaxError, lexical);
        assert.throws(() => run(`l: function x() {} ${lexical}`), SyntaxError, lexical);
    }

    // In a block, a function is lexical, with a label too.
    assert.throws(() => run('{ var x; l: function x() {} }'), SyntaxError);
    assert.throws(() => run('{ l: function x() {} var x; }'), SyntaxError);

    for (const source of [
        'l: async function x() {}',
        'l: function* x() {}',
        'if (1) l: function x() {}',
        'while (0) l: function x() {}',
        'l: l: function x() {}',
    ]) {
        assert.throws(() => run(source), SyntaxError, source);
    }

    assert.throws(() => run('"use strict"; l: function x() {}'), SyntaxError);
}

assert.throws(() => parseModule('l: function x() {}'), SyntaxError);
