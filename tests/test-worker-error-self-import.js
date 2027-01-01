// A Worker that imports its own module and handles the error there doesn't hide it from the parent.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

await withFiles({
    'worker.js': `
        import('./worker.js').catch(() => {});
        throw new Error('boom');
    `,
    'main.js': 'new Worker(\'worker.js\').onerror = ({ message }) => console.log(\'error\', message);',
}, async dir => {
    const { status, stdout, stderr } = await runProgram([ neko.exePath, 'run', 'main.js' ], { cwd: dir });

    assert.eq(stdout, 'error boom', stderr);
    assert.eq(status.exit_status, 0, stderr);
});
