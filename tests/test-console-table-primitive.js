import { runTest, checkResult } from './helpers.js';

const { code, stdout, stderr } = await runTest(`
    console.table('hello');
    console.table('%s');
    console.table('hello', [ 'length' ]);
    console.table(42);
    console.table(false);
    console.table(1n);
    console.table(Symbol('x'));
    console.table(null);
    console.table(undefined);
    console.table();
    console.group('group');
    console.table('indented');
`);

checkResult(stderr, '', 'stderr');
checkResult(stdout, [
    'hello',
    '%s',
    'hello',
    '42',
    'false',
    '1n',
    'Symbol(x)',
    'null',
    'undefined',
    'undefined',
    'group',
    '  indented',
    ''
].join('\n'), 'stdout');
checkResult(String(code), '0', 'exit code');
