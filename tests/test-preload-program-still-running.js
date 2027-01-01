// A program that a preload has started without waiting for it still has to end before the 'load' event.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

await withFiles({
    'main.js': `
        console.log('start');
        await new Promise(resolve => setTimeout(resolve, 10));
        console.log('end');
    `,
    'never.js': 'console.log(\'start\'); await new Promise(() => {});',
    'preload.js': `
        import(neko.args.at(-1));
        addEventListener('load', () => console.log('load'));
    `,
}, async dir => {
    const run = file => runProgram([ neko.exePath, '--preload', 'preload.js', 'run', `./${file}` ], { cwd: dir });
    const [ main, never ] = await Promise.all([ run('main.js'), run('never.js') ]);

    assert.eq(main.stdout, 'start\nend\nload', main.stderr);
    assert.eq(main.status.exit_status, 0, main.stderr);

    assert.eq(never.stdout, 'start');
    assert.ok(never.stderr.includes('never.js'), never.stderr);
    assert.eq(never.status.exit_status, 13);
});
