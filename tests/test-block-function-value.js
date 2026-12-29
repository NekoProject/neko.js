import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

const directEval = new Function('source', 'return eval(source);');

// In sloppy mode, a function in a block is also a variable outside of the block. When the
// declaration runs, it gets the value that the name has in the block at that time.
const programs = [
    [ '{ x1.a = 1; function x1() {} }', 'x1.a', 1 ],
    [ '{ function x2() {} x2.a = 1; }', 'x2.a', 1 ],
    [ '{ x3 = 1; function x3() {} }', 'x3', 1 ],
    [ '{ function x4() {} x4 = 1; }', 'typeof x4', 'function' ],
    [ '{ function x5() {} } x5 = 1;', 'x5', 1 ],
    [ 'if (1) { function x6() {} var object6 = new x6(); }', 'object6 instanceof x6', true ],
    [ 'var read7; { function x7() {} read7 = () => x7; } x7 = 1;', 'typeof read7()', 'function' ],
    // Several functions with the same name in one block share a variable.
    [ '{ function x8(a) {} function x8(a, b) {} }', 'x8.length', 2 ],
    [ '{ function x9(a) {} x9 = 1; function x9(a, b) {} }', 'x9', 1 ],
    [ 'switch (1) { case 1: function x10(a) {} break; case 2: function x10(a, b) {} }', 'x10.length', 2 ],
    [ 'switch (2) { case 1: function x11(a) {} break; case 2: function x11(a, b) {} }', 'x11.length', 2 ],
    [ '{ function x12(a) {} { function x12(a, b) {} } }', 'x12.length', 2 ],
    [ '{ { function x13(a) {} } function x13(a, b) {} }', 'x13.length', 2 ],
    // The variable outside of the block is not reset if it exists already.
    [ 'var early14 = x14.length; function x14(a) {} { function x14(a, b) {} }', 'early14 + " " + x14.length', '1 2' ],
    [ 'function x15(a) {} if (0) function x15(a, b) {}', 'x15.length', 1 ],
    [ 'var x16 = 1; if (0) { function x16() {} }', 'x16', 1 ],
    [ 'var early17 = typeof x17; { function x17() {} }', 'early17 + " " + typeof x17', 'undefined function' ],
    [ 'with ({ x18: 1 }) { function x18() {} var inner18 = typeof x18; }', 'inner18 + " " + typeof x18', 'function function' ],
];

for (const [ body, result, expected ] of programs) {
    assert.eq(new Function(`${body} return ${result};`)(), expected, `function: ${body}`);
    assert.eq(directEval(`${body} ${result};`), expected, `direct eval: ${body}`);
    assert.eq((0, eval)(`${body} ${result};`), expected, `eval: ${body}`);
}

const source = programs.map(([ body, result ]) => `${body} console.log(${result});`).join(' ');
const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', source ], { stdin: 'ignore' });

assert.eq(stdout, programs.map(([ , , expected ]) => expected).join('\n'), stderr);

// Each time the block runs, it has a new function.
assert.eq(new Function(`
    var inner = [], outer;
    for (var i = 0; i < 2; i++) { function x() { return x; } inner.push(x); outer ??= x; }
    return [ inner[0] === inner[1], x === inner[1], inner[0]() === inner[0], outer === inner[0] ];
`)(), [ false, true, true, true ]);
