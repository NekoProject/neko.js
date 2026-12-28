// A preload that replaces the import map does so in every Worker as well. Its own
// imports use the map of --import-map there, as they do on the main thread.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'map.json': JSON.stringify({ imports: { pkg: './original.js' } }),
    'original.js': 'export default \'original\';',
    'replaced.js': 'export default \'replaced\';',
    'preload.js': `
        import pkg from 'pkg';

        console.log('preload:', pkg);
        neko.setImportMap({ imports: { pkg: './replaced.js' } }, import.meta.dirname);
    `,
    'worker.js': 'import pkg from \'pkg\'; postMessage(pkg); close();',
    'main.js': `
        import pkg from 'pkg';

        console.log('main:', pkg);

        const worker = new Worker('worker.js');

        worker.onmessage = e => console.log('worker:', e.data);
        worker.onerror = e => console.log('worker:', e.message);
    `,
}, async dir => {
    const { status, stdout, stderr } = await runProgram([
        neko.exePath, '--preload', 'preload.js', 'run', '--import-map', 'map.json', 'main.js'
    ], { cwd: dir });

    assert.eq(stdout, 'preload: original\nmain: replaced\npreload: original\nworker: replaced', stderr);
    assert.eq(status.exit_status, 0, stderr);
});
