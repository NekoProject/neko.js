// neko.setImportMap() only affects the thread that calls it. Workers use the map
// the program was started with, if there is one.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'map.json': JSON.stringify({ imports: { pkg: './from-file.js' } }),
    'from-file.js': 'export default \'from the file\';',
    'from-program.js': 'export default \'from the program\';',
    'worker.js': 'import pkg from \'pkg\'; postMessage(pkg); close();',
    'main.js': `
        neko.setImportMap({ imports: { pkg: './from-program.js' } }, import.meta.dirname);
        console.log('main:', (await import('pkg')).default);

        const worker = new Worker('worker.js');

        worker.onmessage = e => console.log('worker:', e.data);
        worker.onerror = e => console.log('worker:', e.message);
    `,
}, async dir => {
    const without = await runProgram([ neko.exePath, 'run', 'main.js' ], { cwd: dir });

    assert.eq(without.stdout, 'main: from the program\nworker: could not load \'pkg\'', without.stderr);
    assert.eq(without.status.exit_status, 0, without.stderr);

    const withMap = await runProgram(
        [ neko.exePath, 'run', '--import-map', 'map.json', 'main.js' ], { cwd: dir });

    assert.eq(withMap.stdout, 'main: from the program\nworker: from the file', withMap.stderr);
    assert.eq(withMap.status.exit_status, 0, withMap.stderr);
});
