// A preload that handles the error of a Worker's module doesn't hide it from the parent.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

const catching = file => `
    if (globalThis.postMessage) {
        await import('./${file}').catch(e => postMessage('caught ' + e.message));
    }
`;

await withFiles({
    'throw.js': 'postMessage(\'run\'); throw new Error(\'boom\');',
    'throw-later.js': 'postMessage(\'run\'); await new Promise(resolve => setTimeout(resolve, 10)); throw new Error(\'boom\');',
    'catch-throw.js': catching('throw.js'),
    // Without the await, the module is still running when the Worker gets to its program.
    'catch-throw-later.js': catching('throw-later.js').replace('await ', ''),
    'main.js': `
        const worker = new Worker(neko.args.at(-1));

        worker.onmessage = ({ data }) => console.log(data);
        worker.onerror = ({ message }) => console.log('error', message);
    `,
}, async dir => {
    for (const file of [ 'throw.js', 'throw-later.js' ]) {
        const { status, stdout, stderr } = await runProgram([
            neko.exePath, '--preload', `catch-${file}`, 'run', 'main.js', file
        ], { cwd: dir });

        assert.eq(stdout, 'run\ncaught boom\nerror boom', `${file}: ${stderr}`);
        assert.eq(status.exit_status, 0, stderr);
    }
});
