import { runTest, checkResult } from './helpers.js';

const tables = [
    '[ { a: null }, null ]',
    '[ { a: 1 }, undefined ]',
    '[ null, { a: 1 } ], [ \'a\' ]',
];

for (const args of tables) {
    const { code, stdout, stderr } = await runTest(`console.table(${args})`);

    checkResult(stderr, '', `stderr of ${args}`);
    checkResult(stdout, /^┌.*┐\n│ \(index\) │ a .*│\n├.*┤\n│ 0 .*│\n│ 1 .*│\n└.*┘\n$/, `stdout of ${args}`);
    checkResult(String(code), '0', `exit code of ${args}`);
}
