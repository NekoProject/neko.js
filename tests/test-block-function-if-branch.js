import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

const directEval = new Function('source', 'return eval(source);');

// A function that is a branch of an `if` statement is in a block of its own: the other branch and
// the condition don't share its name.
const programs = [
    [ 'if (1) function x1(a) {} else function x1(a, b) {}', 'x1.length', 1 ],
    [ 'if (0) function x2(a) {} else function x2(a, b) {}', 'x2.length', 2 ],
    [ 'if (0) function x3(a) {} else if (1) function x3(a, b) {} else function x3(a, b, c) {}', 'x3.length', 2 ],
    [ 'if (0) function x4(a) {} else if (0) function x4(a, b) {} else function x4(a, b, c) {}', 'x4.length', 3 ],
    [ 'if (x5 = 2) function x5() {}', 'typeof x5', 'function' ],
    [ 'if (x6 = 0) function x6() {}', 'x6', 0 ],
    [ 'if (typeof x7 === "undefined") function x7() {}', 'typeof x7', 'function' ],
    [ 'if (typeof x8 !== "undefined") function x8() {}', 'typeof x8', 'undefined' ],
    [ 'var read9; if (read9 = () => x9) function x9() {} x9 = 1;', 'read9()', 1 ],
    [ 'if (1) function x10() { return x10; } else function x10() {}', 'x10() === x10', true ],
    [ 'var log11 = []; for (var i11 = 0; i11 < 2; i11++) { if (i11) function x11(a) {} else function x11(a, b) {} log11.push(x11.length); }', 'log11.join()', '2,1' ],
    [ 'let x12 = 1; if (1) function x12() {} else function x12() {}', 'x12', 1 ],
];

for (const [ body, result, expected ] of programs) {
    assert.eq(new Function(`${body} return ${result};`)(), expected, `function: ${body}`);
    assert.eq(directEval(`${body} ${result};`), expected, `direct eval: ${body}`);
    assert.eq((0, eval)(`${body} ${result};`), expected, `eval: ${body}`);
}

const source = programs.map(([ body, result ]) => `${body} console.log(${result});`).join(' ');
const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', source ], { stdin: 'ignore' });

assert.eq(stdout, programs.map(([ , , expected ]) => expected).join('\n'), stderr);

// Only a function without a label is allowed there, and only in sloppy mode.
for (const statement of [ 'function* x() {}', 'async function x() {}', 'l: function x() {}', 'let x;', 'class x {}' ]) {
    assert.throws(() => new Function(`if (1) ${statement}`), SyntaxError, statement);
    assert.throws(() => new Function(`if (1); else ${statement}`), SyntaxError, `else ${statement}`);
}

assert.throws(() => new Function('"use strict"; if (1) function x() {}'), SyntaxError);
assert.throws(() => new Function('"use strict"; if (1); else function x() {}'), SyntaxError);
