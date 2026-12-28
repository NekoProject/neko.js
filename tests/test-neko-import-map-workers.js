// Every Worker uses the map of --import-map, whether it was started from a file,
// from a Blob URL or by another Worker.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'map.json': JSON.stringify({ imports: { pkg: './pkg.js' } }),
    'pkg.js': 'export default \'mapped\';',
    'worker.js': 'import pkg from \'pkg\'; postMessage(pkg);',
    'nested.js': `
        const inner = new Worker('worker.js');

        inner.onmessage = e => postMessage(e.data);
        inner.onerror = e => postMessage(e.message);
    `,
    'main.js': `
        const blob = new Blob([ await neko.readFile('worker.js') ]);
        const workers = { file: 'worker.js', blob: URL.createObjectURL(blob), nested: 'nested.js' };

        for (const [ name, specifier ] of Object.entries(workers)) {
            const worker = new Worker(specifier);

            console.log(name, await new Promise(resolve => {
                worker.onmessage = e => resolve(e.data);
                worker.onerror = e => resolve(e.message);
            }));
            worker.terminate();
        }
    `,
}, async dir => {
    const { status, stdout, stderr } = await runProgram(
        [ neko.exePath, 'run', '--import-map', 'map.json', 'main.js' ], { cwd: dir });

    assert.eq(stdout, 'file mapped\nblob mapped\nnested mapped', stderr);
    assert.eq(status.exit_status, 0, stderr);
});
