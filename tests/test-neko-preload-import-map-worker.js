// A preload runs in every Worker too, and can use the import map there.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'map.json': JSON.stringify({ imports: { pkg: './pkg.js' } }),
    'pkg.js': 'export default \'mapped\';',
    'preload.js': 'import pkg from \'pkg\'; console.log(\'preload\', pkg);',
    'worker.js': 'postMessage(\'worker ran\'); close();',
    'main.js': `
        const worker = new Worker('worker.js');

        worker.onmessage = e => console.log(e.data);
        worker.onerror = e => console.log(e.message);
    `,
}, async dir => {
    const { status, stdout, stderr } = await runProgram([
        neko.exePath, '--preload', 'preload.js', 'run', '--import-map', 'map.json', 'main.js'
    ], { cwd: dir });

    assert.eq(stdout, 'preload mapped\npreload mapped\nworker ran', stderr);
    assert.eq(status.exit_status, 0, stderr);
});
