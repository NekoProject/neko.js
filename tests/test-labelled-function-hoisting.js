import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

const directEval = new Function('source', 'return eval(source);');

// At the top level of a script or a function, a function with a label exists before the
// code runs, like one without a label.
const programs = [
    [ 'var early = f1(); l: function f1() { return 1; }', 'early', 1 ],
    [ 'f2 = 2; l: function f2() {}', 'f2', 2 ],
    [ 'var f3 = 3; l: function f3() {}', 'f3', 3 ],
    [ 'l: function f4() { return 1; } function f4() { return 2; }', 'f4()', 2 ],
    [ 'function f5() { return 1; } l: function f5() { return 2; }', 'f5()', 2 ],
    [ 'l: function f6() { return 1; } { function f6() { return 2; } }', 'f6()', 2 ],
    // One in a block only becomes visible outside of the block when its declaration runs.
    [ 'var before = typeof f7; { l: function f7() {} }', 'before + " " + typeof f7', 'undefined function' ],
];

for (const [ body, result, expected ] of programs) {
    assert.eq((0, eval)(`${body} ${result};`), expected, `eval: ${body}`);
    assert.eq(directEval(`${body} ${result};`), expected, `direct eval: ${body}`);
    assert.eq(new Function(`${body} return ${result};`)(), expected, `function: ${body}`);
}

const source = programs.map(([ body, result ]) => `${body} console.log(${result});`).join(' ');
const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', source ], { stdin: 'ignore' });

assert.eq(stdout, programs.map(([ , , expected ]) => expected).join('\n'), stderr);

assert.eq(new Function('x', 'l: function x() {} return typeof arguments[0];')(1), 'function');
assert.eq((0, eval)('1; l: function f8() {}'), 1);
