// What an import map blocks is blocked in a Worker too.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'map.json': JSON.stringify({ imports: { pkg: null } }),
    'worker.js': 'import \'pkg\';',
    'main.js': `
        const worker = new Worker('worker.js');

        worker.onerror = e => console.log(e.message);
    `,
}, async dir => {
    const { status, stdout, stderr } = await runProgram(
        [ neko.exePath, 'run', '--import-map', 'map.json', 'main.js' ], { cwd: dir });

    assert.eq(stdout, 'import of \'pkg\' was blocked by import map', stderr);
    assert.eq(status.exit_status, 0, stderr);
});
