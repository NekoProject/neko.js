import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

const directEval = new Function('source', 'eval(source);');
const functionBody = source => new Function(source)();

// In sloppy mode, a function in a block also adds a `var` outside of the block. It conflicts
// with nothing, and must not hide the conflicts of the declarations after it.
const functions = [ '{ function x() {} }', 'if (0) function x() {}' ];
const invalid = [
    'let x; function x() {}',
    'let x; l: function x() {}',
    'let x; var x;',
    'let x; { var x; }',
    'let x; let x;',
    'class x {} const x = 1;',
    'function x() {} let x;',
    'l: function x() {} let x;',
    'var x; let x;',
    '{ var x; } let x;',
    '{ var x; let x; }',
];
const valid = [
    'var x;',
    'function x() {}',
    'var x; { let x; }',
];

for (const run of [ eval, directEval, functionBody ]) {
    for (const fn of functions) {
        for (const rest of invalid) {
            assert.throws(() => run(`${fn} ${rest}`), SyntaxError, `${fn} ${rest}`);
        }

        for (const rest of [ ...valid, 'let x;', 'let x; { function x() {} }' ]) {
            run(`${fn} ${rest}`);
        }
    }
}

// `neko eval` declares variables differently from `eval()`.
const parses = async source => {
    const { status, stderr } = await runProgram([ neko.exePath, 'eval', source ], { stdin: 'ignore' });

    assert.ok(status.exit_status === 0 || stderr.includes('SyntaxError'), `${source}: ${stderr}`);

    return status.exit_status === 0;
};

await Promise.all([
    ...invalid.map(async rest => assert.ok(!await parses(`${functions[0]} ${rest}`), rest)),
    ...valid.map(async rest => assert.ok(await parses(`${functions[0]} ${rest}`), rest)),
]);
