import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

const directEval = new Function('source', 'return eval(source);');

// A function in a block stays in the block if a `var` in its place would conflict with a
// lexical declaration around it, also with one that comes later.
const inBlock = [
    '{ { function x() {} } let x = 1; }',
    '{ let x = 1; { function x() {} } }',
    '{ { function x() {} } const x = 1; }',
    '{ { function x() {} } class x {} }',
    '{ { function x() {} } function* x() {} }',
    '{ { function x() {} } async function x() {} }',
    '{ if (1) function x() {} let x = 1; }',
    '{ { { function x() {} } } let x = 1; }',
    'switch (0) { case 0: { function x() {} } default: let x = 1; }',
    'for (let x of [ 1 ]) { function x() {} }',
    'try { throw [ 1 ]; } catch ([ x ]) { { function x() {} } }',
];

for (const body of inBlock) {
    assert.eq(new Function(`${body} return typeof x;`)(), 'undefined', `function: ${body}`);
    assert.eq(directEval(`${body} typeof x;`), 'undefined', `direct eval: ${body}`);
    assert.eq((0, eval)(`${body} typeof x;`), 'undefined', `eval: ${body}`);
}

// The declaration can be at the top level.
const topLevel = [
    [ '{ function x1() {} } let x1 = 1;', 'x1', 1 ],
    [ '{ function x2() {} } const x2 = 1;', 'x2', 1 ],
    [ '{ function x3(a) {} } class x3 {}', 'x3.length', 0 ],
    [ 'if (1) function x4() {} let x4 = 1;', 'x4', 1 ],
    [ 'let x5 = 1; { function x5() {} }', 'x5', 1 ],
    [ 'let read6 = () => x6; { function x6() {} } let x6 = 1;', 'read6()', 1 ],
];

for (const [ body, result, expected ] of topLevel) {
    assert.eq(new Function(`${body} return ${result};`)(), expected, `function: ${body}`);
    assert.eq(directEval(`${body} ${result};`), expected, `direct eval: ${body}`);
    assert.eq((0, eval)(`${body} ${result};`), expected, `eval: ${body}`);
}

// `neko eval` declares variables differently from `eval()`.
const source = [ ...topLevel, ...inBlock.map((body, i) => [ body.replaceAll('x', `y${i}`), `typeof y${i}`, 'undefined' ]) ];
const { stdout, stderr } = await runProgram([
    neko.exePath, 'eval', source.map(([ body, result ]) => `${body} console.log(${result});`).join(' '),
], { stdin: 'ignore' });

assert.eq(stdout, source.map(([ , , expected ]) => expected).join('\n'), stderr);

// These don't conflict: another block, and the parameter of a catch clause.
for (const body of [
    '{ function x() {} } { let x = 1; }',
    '{ let x = 1; } { function x() {} }',
    'try { throw 1; } catch (x) { { function x() {} } }',
]) {
    assert.eq(new Function(`${body} return typeof x;`)(), 'function', body);
}
