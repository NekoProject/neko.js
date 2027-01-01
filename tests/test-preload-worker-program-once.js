// The file of a Worker doesn't run again in it if a preload has loaded it there.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

await withFiles({
    // Only in the Worker, which has postMessage().
    'worker.js': 'globalThis.postMessage?.(\'worker\');',
    'importer.js': 'import \'./worker.js\'; globalThis.postMessage?.(\'importer\');',
    'main.js': `
        const worker = new Worker('worker.js');

        worker.onmessage = ({ data }) => console.log(data);
        worker.postMessage('end');
    `,
    'end.js': 'globalThis.postMessage && addEventListener(\'message\', () => { postMessage(\'end\'); close(); });',
}, async dir => {
    for (const [ preload, expected ] of [
        [ 'worker.js', 'worker\nend' ],
        [ 'importer.js', 'worker\nimporter\nend' ],
    ]) {
        const { status, stdout, stderr } = await runProgram([
            neko.exePath, '--preload', preload, '--preload', 'end.js', 'run', 'main.js'
        ], { cwd: dir });

        assert.eq(stdout, expected, `${preload}: ${stderr}`);
        assert.eq(status.exit_status, 0, stderr);
    }
});
